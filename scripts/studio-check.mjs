// Product workflows in installed Google Chrome. Run browser suites sequentially.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { transform, build } from 'esbuild'
import { parse, compileScript, compileTemplate } from 'vue/compiler-sfc'
import { startStudio } from '../cli/studio.mjs'
import { launchChrome, servePlayground, waitForCanvasPixels } from './lib/browser.mjs'

const built = process.argv.includes('--built')
const app = built ? await startStudio({ port: 0 }) : await servePlayground()
const { server } = app
// A nested mount catches absolute asset URLs that break on static hosts.
if (built) {
  const [serve] = server.listeners('request')
  server.removeAllListeners('request')
  server.on('request', (req, res) => {
    if (!req.url.startsWith('/demo/badgecraft/')) { res.writeHead(404).end(); return }
    req.url = req.url.slice('/demo/badgecraft'.length)
    serve(req, res)
  })
}
let browser
const artwork = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#ed6388" d="M50 5 95 90H5z"/><text x="30" y="70">A &amp; B</text></svg>'
const artifactDir = fileURLToPath(new URL('../artifacts/studio-check', import.meta.url))
await mkdir(artifactDir, { recursive: true })
const base = built ? `${app.url}/demo/badgecraft` : app.url
let checks = 0
const check = (name, condition) => { assert.ok(condition, name); console.log(`✓ ${name}`); checks++ }
const radio = (page, name, value) => page.locator(`input[name=${name}][value="${value}"]`)
const choose = (page, group, label) => page.getByRole('group', { name: new RegExp(`^${group}`) }).getByRole('radio', { name: label, exact: true }).check()
const ready = (page) => page.waitForFunction(() => window.__ready)
// Drafts save shortly after the last change; wait before reloading.
const saved = (page) => page.waitForTimeout(400)
const exportEnabled = (page) => page.waitForFunction(() => !document.querySelector('#png').disabled)
const codeFormats = { react: 'React', vue: 'Vue', element: 'Web Component', html: 'Plain HTML', vanilla: 'JavaScript' }

try {
  browser = await launchChrome()
  const context = await browser.newContext({ viewport: { width: 1360, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${base}/index.html`)
  await ready(page)
  check('every gallery example links to the Studio', await page.getByRole('link', { name: /^Customize .* in the Studio$/ }).count() === 12)
  await page.screenshot({ path: `${artifactDir}/landing.png`, fullPage: true })
  const appleLink = page.getByRole('link', { name: 'Customize Apple in the Studio' })
  const appleUrl = await appleLink.evaluate((link) => link.href)
  const googleUrl = await page.getByRole('link', { name: 'Customize Google in the Studio' }).evaluate((link) => link.href)
  await appleLink.click()
  await ready(page)
  check('gallery link restores the complete material recipe', await radio(page, 'metal', 'silver').isChecked() && await radio(page, 'base', 'obsidian').isChecked() && await radio(page, 'frame', 'circle').isChecked() && await radio(page, 'artwork', 'apple').isChecked())
  check('gallery link is cleared so a reload restores the draft', !page.url().includes('sample='))
  await page.getByText('Shape & depth', { exact: true }).click()
  const wire = page.getByRole('textbox', { name: 'Wire width value (%)', exact: true })
  const auto = page.getByRole('button', { name: 'Set wire width to automatic' })
  await wire.focus()
  await wire.press('Tab')
  check('leaving the wire readout untouched preserves Auto', await wire.inputValue() === 'Auto' && await auto.isDisabled())
  await wire.click()
  await page.keyboard.type('1.2')
  await wire.press('Enter')
  check('typing the automatic slider position sets an explicit width', await wire.inputValue() === '1.2%' && await auto.isEnabled())
  await page.getByRole('button', { name: 'Get code' }).click()
  const apple = await readFile(new URL('../playground/public/logos/apple.svg', import.meta.url), 'utf8')
  check('gallery code includes the original Apple SVG', (await page.locator('#code').textContent()).includes(apple.trim()))
  check('generated code includes the numeric wire width', (await page.locator('#code').textContent()).includes('"outline": 0.012'))
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  check('undo restores automatic wire width', await wire.inputValue() === 'Auto')
  await wire.fill('1,45%')
  await wire.press('Tab')
  check('half steps round up in displayed units', await wire.inputValue() === '1.5%')
  await auto.click()
  await wire.fill('1.2%')
  await wire.press('Tab')
  check('explicit wire width with a percent sign applies on blur', await wire.inputValue() === '1.2%')
  await auto.click()
  check('reset restores automatic wire width', await wire.inputValue() === 'Auto')
  await page.getByText('Shape & depth', { exact: true }).click()
  await page.getByText('Materials', { exact: true }).click()
  check('preset sliders display their effective values', await page.locator('[name=metalRoughness]').inputValue() === '0.24' && await page.locator('[name=enamelClearcoat]').inputValue() === '1')
  await choose(page, 'Metal', 'Glass')
  check('glass exposes its preset transmission', await page.locator('[name=metalTransmission]').inputValue() === '1')
  await page.locator('[name=metalTransmission]').fill('0.7')
  await page.locator('[name=metalRoughness]').fill('0.42')
  await page.locator('[name=metalTint]').fill('#3182ed')
  const grid = page.getByRole('button', { name: 'Transparency grid' })
  await grid.click()
  check('transparency grid sits behind the preview', await page.locator('.stage-badge.has-grid canvas').isVisible())
  await page.screenshot({ path: `${artifactDir}/glass.png` })
  await grid.click()
  await page.getByRole('button', { name: 'Get code' }).click()
  const glassCode = await page.locator('#code').textContent()
  check('glass tint, transmission and frosting reach generated code', ['"preset": "glass"', '"color": "#3182ed"', '"transmission": 0.7', '"roughness": 0.42'].every(value => glassCode.includes(value)))
  await page.keyboard.press('Escape')
  // One click turns any artwork into a thick glass body, and undoes in one step.
  const wires = await page.locator('.stage canvas').evaluate(canvas => canvas.toDataURL())
  await page.getByRole('button', { name: /^Solid glass/ }).click()
  check('solid glass tints single-ink artwork', await radio(page, 'metal', 'glass').isChecked() && await radio(page, 'mode', 'embossed').isChecked() && !(await page.locator('[name=metalTint]').locator('..').getByText('SVG', { exact: true }).isVisible()) && await page.locator('[name=baseColor]').inputValue() === '#4a7dff')
  check('solid glass resculpts the preview', await waitForCanvasPixels(page, '.stage canvas', wires, 'change'))
  await page.screenshot({ path: `${artifactDir}/solid-glass.png` })
  await page.getByRole('button', { name: 'Undo' }).click()
  check('solid glass is a single undo step', !(await radio(page, 'mode', 'embossed').isChecked()))
  await page.getByRole('button', { name: /^Solid glass/ }).click()
  await choose(page, 'Artwork', 'Google')
  check('solid glass follows the artwork to its own colours', await page.locator('[name=metalTint]').locator('..').getByText('SVG', { exact: true }).isVisible())
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await choose(page, 'Enamel', 'Glass')
  await page.locator('[name=enamelTint]').fill('#f71b71')
  await page.getByRole('button', { name: 'Restore SVG fill colours' }).click()
  check('resetting glass tint restores artwork colours', await page.locator('[name=enamelTint]').locator('..').getByText('SVG', { exact: true }).isVisible())
  await choose(page, 'Enamel', 'Enamel')
  await choose(page, 'Metal', 'Brushed gold')
  check('switching from glass hides transmission', await page.locator('[name=metalTransmission]').count() === 0)
  check('selecting a preset updates its dependent controls', await page.locator('[name=metalBrushed]').inputValue() === '0.7')
  const brushed = page.getByRole('textbox', { name: 'metal Brushed value (%)', exact: true })
  check('readouts use the slider units', await brushed.inputValue() === '70%')
  await brushed.click()
  await page.keyboard.type('43')
  check('click and type replaces the full value', await brushed.inputValue() === '43')
  check('typing does not commit partial values', await page.locator('[name=metalBrushed]').inputValue() === '0.7')
  await brushed.press('Escape')
  check('Escape restores the preset without an override', await brushed.inputValue() === '70%' && await page.getByRole('button', { name: 'Restore metal brushed to preset' }).isDisabled())
  await brushed.fill('43%')
  await brushed.press('Enter')
  check('Enter applies a percentage', await page.locator('[name=metalBrushed]').inputValue() === '0.43')
  await brushed.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${artifactDir}/numeric-controls.png` })
  await brushed.fill('invalid')
  await brushed.press('Tab')
  check('bad input restores the last value on blur', await brushed.inputValue() === '43%')
  await brushed.fill('150')
  await brushed.press('Tab')
  check('typed values respect the slider bounds', await brushed.inputValue() === '100%')
  await brushed.fill('0')
  await brushed.press('Enter')
  await page.getByRole('button', { name: 'Get code' }).click()
  await page.getByRole('tab', { name: 'JavaScript' }).click()
  check('explicit zero overrides survive code generation', (await page.locator('#code').textContent()).includes('"brushed": 0'))
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Restore metal brushed to preset' }).click()
  await page.getByRole('button', { name: 'Get code' }).click()
  check('individual preset reset removes the override', await page.locator('[name=metalBrushed]').inputValue() === '0.7' && !(await page.locator('#code').textContent()).includes('"brushed":'))
  await page.keyboard.press('Escape')
  check('code dialog closes with Escape', await page.locator('dialog').evaluate((dialog) => !dialog.open))

  // Frame options sit under the frame picker and reach the preview and the code.
  const before = await page.locator('#hero canvas').evaluate((canvas) => canvas.toDataURL())
  const inset = page.getByRole('textbox', { name: 'Artwork inset value (%)', exact: true })
  await inset.fill('39,7')
  await inset.press('Enter')
  check('decimal comma input snaps to a whole percent', await inset.inputValue() === '40%')
  check('artwork inset changes the preview', await waitForCanvasPixels(page, '#hero canvas', before, 'change'))
  await page.getByRole('button', { name: 'Get code' }).click()
  await page.getByRole('tab', { name: 'React', exact: true }).click()
  check('artwork inset is written into the frame options', /"frame": \{\s+"shape": "circle",\s+"padding": 0.4\s+\}/.test(await page.locator('#code').textContent()))
  await page.keyboard.press('Escape')
  await choose(page, 'Frame', 'No frame')
  check('frame options hide without a frame', await page.locator('[name=framePadding]').count() === 0 && await page.locator('[name=innerRing]').count() === 0)
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  check('undo restores the frame and its inset', await radio(page, 'frame', 'circle').isChecked() && await page.locator('[name=framePadding]').inputValue() === '0.22')

  await page.locator('#svg-file').setInputFiles({ name: 'triangle.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(artwork) })
  await page.waitForFunction(() => document.querySelector('input[name=artwork][value=custom]')?.checked && !document.querySelector('#png').disabled)
  check('file import selects custom artwork', await page.locator('[name=custom]').inputValue() === artwork)
  check('imported file name labels the preview', await page.locator('.stage-name').textContent() === 'triangle.svg')
  const codeByFormat = {}
  const copyCode = page.getByRole('button', { name: 'Copy code', exact: true })
  const copiedButton = page.getByRole('button', { name: 'Copied', exact: true })
  await page.getByRole('button', { name: 'Get code' }).click()
  for (const [format, tab] of Object.entries(codeFormats)) {
    await page.getByRole('tab', { name: tab, exact: true }).click()
    if (format === 'vue') check('Vue immediately restores Copy code after copying React', await copyCode.isVisible())
    const code = await page.locator('#code').textContent()
    codeByFormat[format] = code
    if (format === 'react' || format === 'vue') {
      await copyCode.click()
      await copiedButton.waitFor()
      check(`${tab} confirms the exact displayed code was copied`, await page.evaluate(() => navigator.clipboard.readText()) === code)
    }
    check(`${format} code contains the actual artwork`, code.includes('M50 5 95 90H5z') && !code.includes('<svg …>'))
    if (format === 'html') check('plain HTML needs no install step', await page.getByText(/^No install needed/).isVisible())
    if (format === 'react') await transform(code, { loader: 'tsx' })
    else if (format === 'vue') {
      const { descriptor, errors: parseErrors } = parse(code)
      assert.deepEqual(parseErrors, [])
      compileScript(descriptor, { id: 'studio-test' })
      assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: 'Award.vue', id: 'studio-test' }).errors, [])
    } else if (format === 'element' || format === 'html') await transform(code.match(/<script type="module">([\s\S]*)<\/script>/)[1], { loader: 'js' })
    else await transform(code, { loader: 'js' })
  }
  const previousNotice = await page.$('#action-status .toast')
  await copyCode.click()
  await copiedButton.waitFor()
  await page.waitForFunction((previous) => {
    const notice = document.querySelector('#action-status .toast')
    return notice !== previous && notice?.textContent.startsWith('Code copied')
  }, previousNotice)
  check('clipboard matches the selected framework code', await page.evaluate(() => navigator.clipboard.readText()) === codeByFormat.vanilla)

  await page.locator('#tab-react').click()
  check('returning to React does not revive Copied', await copyCode.isVisible())
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => new Promise(resolve => { window.finishCopy = resolve })
  })
  await copyCode.click()
  await page.locator('#tab-vue').click()
  await page.locator('#tab-react').click()
  await page.evaluate(() => {
    delete navigator.clipboard.writeText
    window.finishCopy()
    delete window.finishCopy
  })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  check('a delayed copy stays dismissed after switching away and back', await copyCode.isVisible())
  const install = page.getByRole('button', { name: 'Copy install command' })
  const installCopyIcon = install.locator('svg rect')
  await install.click()
  await installCopyIcon.waitFor({ state: 'detached' })
  const delayNextCopy = () => page.evaluate(() => {
    navigator.clipboard.writeText = text => new Promise(resolve => {
      delete navigator.clipboard.writeText
      window.finishCopy = async () => {
        await navigator.clipboard.writeText(text)
        resolve()
      }
    })
  })
  const finishCopy = () => page.evaluate(async () => {
    await window.finishCopy()
    delete window.finishCopy
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await delayNextCopy()
  await copyCode.click()
  await page.locator('#tab-vue').click()
  check('install stays confirmed while the React copy is pending', !await installCopyIcon.isVisible())
  await finishCopy()
  check('the delayed React copy replaces the install command', await page.evaluate(() => navigator.clipboard.readText()) === codeByFormat.react)
  check('the completed React copy clears the install checkmark without confirming Vue', await installCopyIcon.isVisible() && await copyCode.isVisible())

  await delayNextCopy()
  await install.click()
  await copyCode.click()
  await copiedButton.waitFor()
  check('Vue code reaches the clipboard before the delayed install command', await page.evaluate(() => navigator.clipboard.readText()) === codeByFormat.vue)
  await finishCopy()
  check('the delayed install command replaces Vue code', await page.evaluate(() => navigator.clipboard.readText()) === await page.locator('.install-line code').textContent())
  check('only the install command stays confirmed after it finishes last', !await installCopyIcon.isVisible() && await copyCode.isVisible())
  await page.keyboard.press('Escape')

  // Exercise the generated recipe against the distributable in production mode.
  if (built) {
    const bundle = await build({ entryPoints: [fileURLToPath(new URL('../dist/index.js', import.meta.url))], bundle: true, write: false, format: 'iife', globalName: 'StudioTestLibrary' })
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
  }
  const generatedWorks = await page.evaluate(async ({ snippet, source }) => {
    const { Badgecraft } = window.StudioTestLibrary ?? await import('/@fs' + source + '/../src/index.ts')
    const settings = new Function(snippet.slice(snippet.indexOf('const options'), snippet.indexOf('// HTML:')) + '\nreturn {...options, svg}')()
    const host = document.createElement('div'); host.style.cssText = 'width:240px;height:240px'; document.body.append(host)
    const badge = new Badgecraft(host, settings)
    try {
      await badge.ready
      const data = badge.canvas.getContext('2d').getImageData(0, 0, badge.canvas.width, badge.canvas.height).data
      return data.some((value, index) => index % 4 === 3 && value > 200)
    } finally { badge.destroy(); host.remove() }
  }, { snippet: codeByFormat.vanilla, source: fileURLToPath(new URL('../playground', import.meta.url)) })
  check('generated recipe renders a nonblank badge', generatedWorks)

  if (built) {
    const embed = await context.newPage()
    // Resolve the generated CDN snippet to the release files before publication.
    await embed.route('https://cdn.jsdelivr.net/npm/badgecraft@*/dist/*.js', async (route) => {
      const name = new URL(route.request().url()).pathname.split('/').pop()
      await route.fulfill({ contentType: 'text/javascript', body: await readFile(new URL(`../dist/${name}`, import.meta.url)) })
    })
    await embed.setContent(codeByFormat.html)
    await embed.locator('badge-craft canvas').waitFor()
    await embed.evaluate(() => document.querySelector('badge-craft').ready)
    check('copied plain HTML renders without npm or build tools', await embed.locator('badge-craft canvas').evaluate((canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 200)))
    await embed.close()
  }

  // Undo and redo.
  await choose(page, 'Metal', 'Copper')
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  await page.keyboard.press('ControlOrMeta+z')
  check('undo restores the previous finish', await radio(page, 'metal', 'brushed-gold').isChecked())
  await page.keyboard.press('ControlOrMeta+Shift+z')
  check('redo reapplies it', await radio(page, 'metal', 'copper').isChecked())
  await page.keyboard.press('ControlOrMeta+z')

  // Saving and recovery after invalid edits.
  await saved(page)
  await page.reload(); await ready(page)
  check('reload restores imported artwork and material settings', await page.locator('[name=custom]').inputValue() === artwork && await radio(page, 'metal', 'brushed-gold').isChecked())
  await page.goto(appleUrl); await ready(page)
  await saved(page)
  const previewStatus = await page.locator('.save-state').textContent()
  await page.reload(); await ready(page)
  check('previewing a gallery recipe preserves the custom draft', await page.locator('[name=custom]').inputValue() === artwork && await radio(page, 'metal', 'brushed-gold').isChecked())
  check('an untouched gallery recipe is labeled as a preview', /preview/i.test(previewStatus))

  // Older Studio versions saved SVGs with an incorrect namespace.
  const wrongNamespace = '<svg xmlns="urn:wrong"><circle r="5"/></svg>'
  const restoreInvalidDraft = async () => {
    await page.evaluate((custom) => {
      const key = 'badgecraft.studio.v2'
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), artwork: 'custom', custom }))
    }, wrongNamespace)
    await page.reload(); await ready(page)
    await page.locator('#artwork-error').waitFor({ state: 'visible' })
  }
  await restoreInvalidDraft()
  await saved(page)
  await page.reload(); await ready(page)
  check('a fallback preview never replaces a restored invalid draft', await page.locator('[name=custom]').inputValue() === wrongNamespace && await radio(page, 'metal', 'brushed-gold').isChecked())
  await page.getByRole('button', { name: 'Edit SVG code' }).click()
  await page.locator('[name=custom]').fill(artwork)
  await saved(page)
  await page.reload(); await ready(page)
  check('repairing a restored SVG saves the draft with its settings', await page.locator('[name=custom]').inputValue() === artwork && await radio(page, 'metal', 'brushed-gold').isChecked())

  await page.goto(appleUrl); await ready(page)
  await page.getByRole('button', { name: 'Get code' }).click()
  await page.keyboard.press('Escape')
  await page.locator('#svg-file').setInputFiles({
    name: 'wrong-namespace.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from(wrongNamespace),
  })
  await page.locator('#artwork-error').waitFor({ state: 'visible' })
  await saved(page)
  check('an invalid SVG namespace leaves Apple in preview', await page.locator('.stage-name').textContent() === 'Apple')
  await page.reload(); await ready(page)
  check('dismissing code and importing an invalid SVG preserves the custom draft', await page.locator('[name=custom]').inputValue() === artwork)

  await page.goto(appleUrl); await ready(page)
  await page.locator('#svg-file').setInputFiles({ name: 'not-art.txt', mimeType: 'text/plain', buffer: Buffer.from('no') })
  await page.locator('#import-error').waitFor({ state: 'visible' })
  await page.getByText('Paste SVG code').click()
  await page.locator('[name=custom]').fill('<svg><broken>')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await saved(page)
  await page.reload(); await ready(page)
  check('rejected imports and undoing invalid SVG leave the draft intact', await page.locator('[name=custom]').inputValue() === artwork)

  const previousPreview = await page.locator('#hero canvas').evaluate((canvas) => canvas.toDataURL())
  const paste = page.getByRole('button', { name: 'Edit SVG code' })
  check('the paste field starts closed', await paste.getAttribute('aria-expanded') === 'false' && !(await page.locator('[name=custom]').isVisible()))
  await paste.click()
  check('the paste button opens its field', await paste.getAttribute('aria-expanded') === 'true' && await page.locator('[name=custom]').isVisible())
  await page.locator('[name=custom]').fill('<svg><broken>')
  await page.locator('#artwork-error').waitFor({ state: 'visible' })
  check('invalid SVG gives a visible error and disables actions', await page.getByRole('button', { name: 'Get code' }).isDisabled() && await page.locator('#png').isDisabled())
  await page.waitForTimeout(300)
  check('invalid SVG preserves the last rendered badge', previousPreview === await page.locator('#hero canvas').evaluate((canvas) => canvas.toDataURL()))
  await saved(page)
  await page.reload(); await ready(page)
  check('invalid input does not overwrite the saved draft', await page.locator('[name=custom]').inputValue() === artwork)
  await page.locator('#svg-file').setInputFiles({ name: 'not-art.txt', mimeType: 'text/plain', buffer: Buffer.from('no') })
  await page.locator('#import-error').waitFor({ state: 'visible' })
  check('non-SVG imports explain the required format', (await page.locator('#import-error').textContent()).includes('Choose an .svg file'))
  await page.locator('#svg-file').setInputFiles({ name: 'too-large.svg', mimeType: 'image/svg+xml', buffer: Buffer.alloc(1024 * 1024 + 1) })
  await page.waitForFunction(() => document.querySelector('#import-error').textContent.includes('1 MB'))
  check('oversized artwork is refused without blocking export', await page.locator('#artwork-error').count() === 0 && await page.locator('#png').isEnabled() && await page.getByRole('button', { name: 'Get code' }).isEnabled())
  await page.locator('#svg-file').setInputFiles({ name: 'valid.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(artwork) })
  await page.locator('#import-error').waitFor({ state: 'detached' })
  await exportEnabled(page)
  check('valid import recovers after errors', await page.locator('#artwork-error').count() === 0)

  // SVG copied from a web page often omits the namespaces that XML requires.
  const copied = '<svg viewBox="0 0 10 10"><defs><circle id="a" cx="5" cy="5" r="4"/></defs><use xlink:href="#a"/></svg>'
  const beforeCopied = await page.locator('#hero canvas').evaluate((canvas) => canvas.toDataURL())
  await page.getByText('Edit SVG code').click()
  await page.locator('[name=custom]').fill(copied)
  check('SVG copied from a web page is accepted', await page.locator('#artwork-error').count() === 0 && await page.locator('#png').isEnabled() && await page.getByRole('button', { name: 'Get code' }).isEnabled())
  check('SVG copied from a web page reaches the preview', await waitForCanvasPixels(page, '#hero canvas', beforeCopied, 'change'))
  check('pasted markup is kept as written', await page.locator('[name=custom]').inputValue() === copied)
  check('SVG copied from a web page has a thumbnail', await page.locator('.artwork-custom img').evaluate((image) => image.decode().then(() => true, () => false)))
  await page.locator('[name=custom]').fill(copied.replace('</svg>', ''))
  await page.locator('#artwork-error').waitFor({ state: 'visible' })
  check('incomplete SVG without namespaces is still rejected', await page.locator('#png').isDisabled())
  await page.locator('[name=custom]').fill(artwork)
  await exportEnabled(page)

  for (const size of [512, 1024, 2048]) {
    await page.locator('#export-size').selectOption(String(size))
    const downloadPromise = page.waitForEvent('download')
    await page.locator('#png').click()
    const download = await downloadPromise
    const bytes = await readFile(await download.path())
    check(`${size}px export has exact PNG dimensions`, bytes.readUInt32BE(16) === size && bytes.readUInt32BE(20) === size)
    await exportEnabled(page)
  }

  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  const [notice, spin] = await Promise.all(['.toast', '.stage-dock .stage-actions'].map((selector) => page.locator(selector).boundingBox()))
  check('notices stay clear of Spin and Glint', notice.y + notice.height <= spin.y)
  check('reset restores the default recipe', await radio(page, 'artwork', 'google').isChecked() && await radio(page, 'metal', 'gold').isChecked())
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
  check('reset can be undone from its notice', await radio(page, 'artwork', 'custom').isChecked() && await page.locator('[name=custom]').inputValue() === artwork)
  await page.getByText('Materials', { exact: true }).click()
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await page.locator('.toast-action').waitFor()
  await choose(page, 'Metal', 'Copper')
  check('a change after Reset withdraws its notice', await radio(page, 'metal', 'copper').isChecked() && await page.locator('.toast').count() === 0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  check('undo after Reset first restores the metal', await radio(page, 'artwork', 'google').isChecked() && await radio(page, 'metal', 'gold').isChecked() && await page.locator('.toast').count() === 0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  check('a second undo restores the badge from before Reset', await radio(page, 'artwork', 'custom').isChecked() && await page.locator('[name=custom]').inputValue() === artwork)
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await saved(page)
  await page.reload(); await ready(page)
  check('reset clears imported artwork after reload', await page.locator('[name=custom]').count() === 1 && await page.locator('[name=custom]').inputValue() === '' && await radio(page, 'artwork', 'google').isChecked())

  await restoreInvalidDraft()
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await page.getByText('Paste SVG code').click()
  await page.locator('[name=custom]').fill('<svg><broken>')
  await page.locator('#artwork-error').waitFor({ state: 'visible' })
  await saved(page)
  await page.reload(); await ready(page)
  check('invalid input after Reset does not restore a discarded invalid draft', await radio(page, 'artwork', 'google').isChecked() && await page.locator('[name=custom]').inputValue() === '')
  await page.screenshot({ path: `${artifactDir}/studio.png` })
  await page.goto(appleUrl); await ready(page)
  await page.getByText('Materials', { exact: true }).click()
  await choose(page, 'Metal', 'Copper')
  await saved(page)
  await page.reload(); await ready(page)
  check('editing a gallery recipe saves it as the new draft', await radio(page, 'artwork', 'apple').isChecked() && await radio(page, 'metal', 'copper').isChecked())

  await page.goto(googleUrl); await ready(page)
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await saved(page)
  await page.reload(); await ready(page)
  check('Reset saves an unchanged Google gallery preview over the previous draft', await radio(page, 'artwork', 'google').isChecked() && await radio(page, 'metal', 'gold').isChecked())

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload(); await ready(page)
  check('mobile Studio has no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth === innerWidth))
  check('mobile Studio keeps export one tap away', await page.locator('#png').isVisible())
  await page.screenshot({ path: `${artifactDir}/mobile.png`, fullPage: true })
  await page.goto(`${base}/index.html`); await ready(page)
  check('mobile landing page has no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth === innerWidth))
  const actionOnFirstScreen = async () => {
    const [badge, action] = await Promise.all(['.hero-badge', '.hero-actions .btn-primary'].map((selector) => page.locator(selector).boundingBox()))
    return badge.y + badge.height < action.y && action.y + action.height <= 844
  }
  check('mobile landing page shows the badge, then the main action, on the first screen', await actionOnFirstScreen())
  // Wider system fonts wrap the headline onto a third line at this width.
  await page.addStyleTag({ content: '.hero h1 { max-width: 320px }' })
  check('the main action stays on the first screen under a three-line headline', await page.locator('.hero h1').evaluate((h1) => h1.offsetHeight > 100) && await actionOnFirstScreen())

  const storagePage = await context.newPage()
  // Vite serves raw imports as modules in development. The built Studio
  // should need no separate requests for either artwork or thumbnails.
  const svgRequests = []
  if (built) await storagePage.route(/\.svg(?:\?|$)/, (route) => {
    svgRequests.push(route.request().url())
    return route.abort()
  })
  await storagePage.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new Error('Storage disabled') }
    Storage.prototype.setItem = () => { throw new Error('Storage disabled') }
  })
  await storagePage.goto(`${base}/studio.html`); await ready(storagePage)
  check('Studio works when local storage is blocked', await storagePage.locator('#png').isEnabled())
  const previews = await storagePage.locator('.artwork-tile img').evaluateAll(async images => {
    await Promise.all(images.map(image => image.decode()))
    return images.length
  })
  check('all eight artwork previews decode and can be selected', previews === 8 && await storagePage.locator('input[name=artwork]:enabled').count() === 8)
  if (built) check('the built Studio starts without requesting SVG files', svgRequests.length === 0)
  await storagePage.close()
  if (built) {
    for (const demo of ['react', 'vue', 'element']) {
      await page.goto(`${base}/${demo}.html`)
      await ready(page)
      check(`production ${demo} demo renders three badges under a subdirectory`, await page.locator('canvas').count() === 3 && await page.locator('canvas').evaluateAll((canvases) => canvases.every((canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 200))))
    }
  }
  check('no uncaught browser errors', errors.length === 0)
  console.log(`${checks} Studio checks passed. Screenshots: artifacts/studio-check/`)
} finally { await browser?.close(); await server.close() }
