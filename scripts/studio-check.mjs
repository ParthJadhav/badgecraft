// Product workflows in installed Google Chrome. Run browser suites sequentially.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { transform, build } from 'esbuild'
import { parse, compileScript, compileTemplate } from 'vue/compiler-sfc'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { startStudio } from '../cli/studio.mjs'

const root = fileURLToPath(new URL('../playground', import.meta.url))
const built = process.argv.includes('--built')
const app = built ? await startStudio({ port: 0 }) : null
const server = app?.server ?? await createServer({ configFile: `${root}/vite.config.ts`, logLevel: 'error', server: { port: 5199 } })
if (!built) await server.listen()
// A nested mount catches absolute asset URLs that break on static hosts.
if (built) {
  const [serve] = server.listeners('request')
  server.removeAllListeners('request')
  server.on('request', (req, res) => {
    if (!req.url.startsWith('/demo/metallic-badge/')) { res.writeHead(404).end(); return }
    req.url = req.url.slice('/demo/metallic-badge'.length)
    serve(req, res)
  })
}
let browser
const artwork = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#ed6388" d="M50 5 95 90H5z"/><text x="30" y="70">A &amp; B</text></svg>'
const artifactDir = fileURLToPath(new URL('../artifacts/studio-check', import.meta.url))
await mkdir(artifactDir, { recursive: true })
const base = app ? `${app.url}/demo/metallic-badge` : 'http://localhost:5199'
let checks = 0
const check = (name, condition) => { assert.ok(condition, name); console.log(`✓ ${name}`); checks++ }
try {
  browser = await chromium.launch({ channel: 'chrome' })
  const context = await browser.newContext({ viewport: { width: 1360, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${base}/index.html`)
  await page.waitForFunction(() => window.__ready)
  check('every gallery example has an accessible Studio link', await page.getByRole('link', { name: /^Open .* in Studio$/ }).count() === 9)
  await page.screenshot({ path: `${artifactDir}/gallery.png`, fullPage: true })
  await page.getByRole('link', { name: 'Open Heart Month in Studio' }).click()
  await page.waitForFunction(() => window.__ready)
  check('gallery link restores the complete material recipe', await page.locator('[name=metal]').inputValue() === 'silver' && await page.locator('[name=accent]').inputValue() === 'candy')
  check('preset sliders display their effective values', await page.locator('[name=metalRoughness]').inputValue() === '0.24' && await page.locator('[name=enamelClearcoat]').inputValue() === '1')
  await page.locator('[name=metal]').selectOption('brushed-gold')
  await page.waitForFunction(() => !document.querySelector('#copy').disabled)
  check('selecting a preset updates its dependent controls', await page.locator('[name=metalBrushed]').inputValue() === '0.7')
  await page.locator('[name=metalBrushed]').fill('0')
  await page.waitForFunction(() => document.querySelector('#code').textContent.includes('"brushed": 0'))
  check('explicit zero overrides survive code generation', await page.locator('#code').textContent().then((code) => code.includes('"brushed": 0')))
  await page.getByRole('button', { name: 'Restore metal brushed to preset' }).click()
  await page.waitForFunction(() => !document.querySelector('#copy').disabled)
  check('individual preset reset removes the override', await page.locator('[name=metalBrushed]').inputValue() === '0.7' && !(await page.locator('#code').textContent()).includes('"brushed":'))

  await page.locator('#svg-file').setInputFiles({ name: 'triangle.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(artwork) })
  await page.waitForFunction(() => !document.querySelector('#copy').disabled && document.querySelector('[name=sample]').value === 'custom')
  check('file import selects custom artwork', await page.locator('[name=custom]').inputValue() === artwork)
  const codeByFormat = {}
  for (const format of ['react', 'vue', 'element', 'html', 'vanilla']) {
    await page.locator('#code-format').selectOption(format)
    const code = await page.locator('#code').textContent()
    codeByFormat[format] = code
    check(`${format} code contains the actual artwork`, code.includes('M50 5 95 90H5z') && !code.includes('<svg …>'))
    if (format === 'react') await transform(code, { loader: 'tsx' })
    else if (format === 'vue') {
      const { descriptor, errors: parseErrors } = parse(code)
      assert.deepEqual(parseErrors, [])
      compileScript(descriptor, { id: 'studio-test' })
      assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: 'Award.vue', id: 'studio-test' }).errors, [])
    } else if (format === 'element' || format === 'html') await transform(code.match(/<script type="module">([\s\S]*)<\/script>/)[1], { loader: 'js' })
    else await transform(code, { loader: 'js' })
  }
  await page.getByRole('button', { name: 'Copy code', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('#action-status').textContent.startsWith('Code copied'))
  check('clipboard matches the selected framework code', await page.evaluate(() => navigator.clipboard.readText()) === codeByFormat.vanilla)

  // Exercise the generated recipe against the distributable in production mode.
  if (built) {
    const bundle = await build({ entryPoints: [fileURLToPath(new URL('../dist/index.js', import.meta.url))], bundle: true, write: false, format: 'iife', globalName: 'StudioTestLibrary' })
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
  }
  const generatedWorks = await page.evaluate(async ({ snippet, source }) => {
    const { MetallicBadge } = window.StudioTestLibrary ?? await import('/@fs' + source + '/../src/index.ts')
    const settings = new Function(snippet.slice(snippet.indexOf('const options'), snippet.indexOf('// HTML:')) + '\nreturn {...options, svg}')()
    const host = document.createElement('div'); host.style.cssText = 'width:240px;height:240px'; document.body.append(host)
    const badge = new MetallicBadge(host, settings)
    try {
      await badge.ready
      const data = badge.canvas.getContext('2d').getImageData(0, 0, badge.canvas.width, badge.canvas.height).data
      return data.some((value, index) => index % 4 === 3 && value > 200)
    } finally { badge.destroy(); host.remove() }
  }, { snippet: codeByFormat.vanilla, source: root })
  check('generated recipe renders a nonblank badge', generatedWorks)

  if (built) {
    const embed = await context.newPage()
    // Resolve the generated CDN snippet to the release files before publication.
    await embed.route('https://cdn.jsdelivr.net/npm/metallic-badge@*/dist/*.js', async (route) => {
      const name = new URL(route.request().url()).pathname.split('/').pop()
      await route.fulfill({ contentType: 'text/javascript', body: await readFile(new URL(`../dist/${name}`, import.meta.url)) })
    })
    await embed.setContent(codeByFormat.html)
    await embed.locator('metallic-badge canvas').waitFor()
    await embed.evaluate(() => document.querySelector('metallic-badge').ready)
    check('copied plain HTML renders without npm or build tools', await embed.locator('metallic-badge canvas').evaluate((canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 200)))
    await embed.close()
  }

  // Saving and recovery after invalid edits.
  await page.reload(); await page.waitForFunction(() => window.__ready)
  check('reload restores imported artwork and material settings', await page.locator('[name=custom]').inputValue() === artwork && await page.locator('[name=metal]').inputValue() === 'brushed-gold')
  const previousPreview = await page.locator('#hero canvas').evaluate((canvas) => canvas.toDataURL())
  await page.locator('[name=custom]').fill('<svg><broken>')
  await page.locator('#artwork-error').waitFor({ state: 'visible' })
  check('invalid SVG gives a visible error and disables actions', await page.locator('#copy').isDisabled() && await page.locator('#png').isDisabled())
  check('invalid SVG preserves the last rendered badge', previousPreview === await page.locator('#hero canvas').evaluate((canvas) => canvas.toDataURL()))
  await page.reload(); await page.waitForFunction(() => window.__ready)
  check('invalid input does not overwrite the saved draft', await page.locator('[name=custom]').inputValue() === artwork)
  await page.locator('#svg-file').setInputFiles({ name: 'not-art.txt', mimeType: 'text/plain', buffer: Buffer.from('no') })
  await page.locator('#artwork-error').waitFor({ state: 'visible' })
  check('non-SVG imports explain the required format', (await page.locator('#artwork-error').textContent()).includes('Choose an .svg file'))
  await page.locator('#svg-file').setInputFiles({ name: 'too-large.svg', mimeType: 'image/svg+xml', buffer: Buffer.alloc(1024 * 1024 + 1) })
  await page.waitForFunction(() => document.querySelector('#artwork-error').textContent.includes('1 MB'))
  check('oversized artwork is rejected before reading', await page.locator('#png').isDisabled())
  await page.locator('#svg-file').setInputFiles({ name: 'valid.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(artwork) })
  await page.waitForFunction(() => !document.querySelector('#png').disabled)
  check('valid import recovers after errors', await page.locator('#artwork-error').isHidden())

  for (const size of [512, 1024, 2048]) {
    await page.locator('#export-size').selectOption(String(size))
    const downloadPromise = page.waitForEvent('download')
    await page.locator('#png').click()
    const download = await downloadPromise
    const bytes = await readFile(await download.path())
    check(`${size}px export has exact PNG dimensions`, bytes.readUInt32BE(16) === size && bytes.readUInt32BE(20) === size)
    await page.waitForFunction(() => !document.querySelector('#png').disabled)
  }

  await page.getByRole('button', { name: 'Reset all', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('#copy').disabled)
  check('reset restores default recipe and clears imported artwork', await page.locator('[name=sample]').inputValue() === 'rainbow' && await page.locator('[name=custom]').inputValue() === '' && await page.locator('[name=metal]').inputValue() === 'gold')
  await page.reload(); await page.waitForFunction(() => window.__ready)
  await page.screenshot({ path: `${artifactDir}/studio.png`, fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload(); await page.waitForFunction(() => window.__ready)
  check('mobile Studio has no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth === innerWidth))
  check('mobile code starts collapsed', !await page.locator('.code-panel').evaluate((details) => details.open))
  await page.screenshot({ path: `${artifactDir}/mobile.png`, fullPage: true })
  await page.goto(`${base}/index.html`); await page.waitForFunction(() => window.__ready)
  check('mobile gallery has no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth === innerWidth))

  const storagePage = await context.newPage()
  await storagePage.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new Error('Storage disabled') }
    Storage.prototype.setItem = () => { throw new Error('Storage disabled') }
  })
  await storagePage.goto(`${base}/studio.html`); await storagePage.waitForFunction(() => window.__ready)
  check('Studio works when local storage is blocked', await storagePage.locator('#copy').isEnabled())
  await storagePage.close()
  if (built) {
    for (const demo of ['react', 'vue', 'element']) {
      await page.goto(`${base}/${demo}.html`)
      await page.waitForFunction(() => window.__ready)
      check(`production ${demo} demo renders three badges under a subdirectory`, await page.locator('canvas').count() === 3 && await page.locator('canvas').evaluateAll((canvases) => canvases.every((canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 200))))
    }
  }
  check('no uncaught browser errors', errors.length === 0)
  console.log(`${checks} Studio checks passed. Screenshots: artifacts/studio-check/`)
} finally { await browser?.close(); await server.close() }
