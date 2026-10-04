// Save deterministic canvas pixels, or compare against a saved reference.
// node scripts/quality-check.mjs artifacts/quality-before
// node scripts/quality-check.mjs artifacts/quality-after artifacts/quality-before
// BADGE_BASELINE_DIR supports the same source snapshot as benchmark.mjs.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, relative, join } from 'node:path'
import { existsSync } from 'node:fs'
import { assertFreshReport, assertStableSource, fileHashes, sourceHash, verifyBaseline } from './lib/performance-baseline.mjs'

const [output, reference] = process.argv.slice(2)
if (!output || (reference && resolve(output) === resolve(reference))) {
  throw new Error('Provide an output directory distinct from the optional reference directory')
}
const qualityOptions = JSON.parse(process.env.QUALITY_OPTIONS || '{}')
if (!qualityOptions || typeof qualityOptions !== 'object' || Array.isArray(qualityOptions)) {
  throw new Error('QUALITY_OPTIONS must be a JSON object of badge options.')
}
const root = fileURLToPath(new URL('../playground', import.meta.url))
const baseline = process.env.BADGE_BASELINE_DIR
const fullSnapshot = baseline && existsSync(`${baseline}/src`)
const sourceRoot = fileURLToPath(new URL('../src', import.meta.url))
const projectRoot = fileURLToPath(new URL('../', import.meta.url))
await assertFreshReport(output)
if (baseline) await verifyBaseline(baseline, { allowLegacy: true })
const currentSourceHash = await sourceHash(sourceRoot)
const snapshotHash = fullSnapshot ? await sourceHash(join(baseline, 'src')) : null
const fixturePaths = ['playground/gallery.ts', 'playground/fixtures']
const fixtures = await fileHashes(projectRoot, fixturePaths)
const overrides = new Map(['render/shaders.ts', 'render/renderer.ts', 'environment.ts', 'materials.ts'].map(path => [
  fileURLToPath(new URL(`../src/${path}`, import.meta.url)), path.split('/').pop(),
]))
const legacyOverrides = baseline && !fullSnapshot ? new Map([...overrides].map(([target, name]) => [relative(sourceRoot, target).split('\\').join('/'), join(baseline, name)])) : new Map()
const measuredSourceHash = snapshotHash ?? await sourceHash(sourceRoot, legacyOverrides)
const server = await createServer({
  configFile: `${root}/vite.config.ts`, logLevel: 'error',
  server: { port: 5197, strictPort: true, hmr: false },
  plugins: baseline ? [{ name: 'quality-baseline', enforce: 'pre',
    load(id) {
      const path = id.split('?')[0]
      if (fullSnapshot && path.startsWith(sourceRoot + '/')) return readFile(join(baseline, 'src', relative(sourceRoot, path)), 'utf8')
      const file = overrides.get(path); return file ? readFile(`${baseline}/${file}`, 'utf8') : null
    },
  }] : [],
})
let browser
const report = { schemaVersion: 2, sourceSha256: measuredSourceHash,
  sourceKind: fullSnapshot ? 'snapshot' : legacyOverrides.size ? 'mixed-legacy' : 'current',
  legacyOverrides: Object.fromEntries(legacyOverrides), fixtures, qualityOptions, cases: [], failures: [] }
try {
  await mkdir(output, { recursive: true })
  await server.listen()
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
  report.browser = browser.version()
  const oldReport = reference ? JSON.parse(await readFile(`${reference}/report.json`, 'utf8')) : null
  if (oldReport && oldReport.browser !== report.browser) throw new Error('Reference uses a different Chrome version; recapture it')
  if (oldReport?.fixtures && JSON.stringify(oldReport.fixtures) !== JSON.stringify(fixtures)) throw new Error('Reference uses different quality fixtures; recapture it')
  if (oldReport && JSON.stringify(oldReport.qualityOptions ?? {}) !== JSON.stringify(qualityOptions)) throw new Error('Reference uses different QUALITY_OPTIONS; capture matching options')
  for (const [size, dpr] of [[110, 1], [400, 1], [640, 1]]) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1600 }, deviceScaleFactor: dpr })
    page.on('pageerror', error => report.failures.push(error.message))
    page.on('console', message => { if (message.type() === 'error') report.failures.push(message.text()) })
    const query = new URLSearchParams({ size: String(size), opts: JSON.stringify(qualityOptions) })
    await page.goto(`http://localhost:5197/gallery.html?${query}`)
    await page.waitForFunction(() => window.__ready === true)
    const renderer = await page.evaluate(() => {
      const gl = window.__badges[0].renderer?.gl
      if (!gl || gl.isContextLost()) throw new Error('Quality checks require working WebGL2')
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      return debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    })
    report.renderer = renderer
    if (oldReport?.renderer && oldReport.renderer !== renderer) throw new Error('Reference uses a different GPU; recapture it')
    for (const [pose, pitch, yaw, roll] of [['front', 0, 0, 0], ['tilt', -25, 45, 12], ['grazing', 15, 85, 0], ['back', -15, 160, -20]]) {
      const name = `${size}px-${dpr}x-${pose}`
      const captured = await page.evaluate(({ pitch, yaw, roll }) => {
        // Force all badges visible, including those outside the viewport.
        return window.__badges.map(badge => {
          badge.visible = true
          badge.resolved.render.pose = { pitch, yaw, roll }
          badge.renderNow()
          if (badge.renderer.gl.getError() !== badge.renderer.gl.NO_ERROR) throw new Error('WebGL error during capture')
          const canvas = badge.canvas
          const bytes = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
          let binary = ''
          for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
          return { width: canvas.width, height: canvas.height, bytes: btoa(binary), png: canvas.toDataURL().split(',')[1] }
        })
      }, { pitch, yaw, roll })
      for (const [index, capture] of captured.entries()) {
        const id = `${name}-${index}`
        if (capture.width !== size * dpr || capture.height !== size * dpr) throw new Error(`Unexpected backing dimensions: ${id}`)
        const bytes = Buffer.from(capture.bytes, 'base64')
        if (!bytes.some((value, index) => index % 4 === 3 && value > 0)) report.failures.push(`Blank badge: ${id}`)
        await writeFile(`${output}/${id}.rgba`, bytes)
        await writeFile(`${output}/${id}.png`, Buffer.from(capture.png, 'base64'))
        const result = { id, width: capture.width, height: capture.height }
        if (reference) {
          const previous = oldReport.cases.find(entry => entry.id === id)
          if (!previous || previous.width !== result.width || previous.height !== result.height) throw new Error(`Reference dimensions differ: ${id}`)
          const before = await readFile(`${reference}/${id}.rgba`)
          if (before.length !== bytes.length) throw new Error(`Reference length differs: ${id}`)
          // Compare premultiplied RGB and alpha. Near-transparent pixels can
          // have unstable straight RGB without any visible colour difference.
          let sum = 0, max = 0, changed = 0
          for (let i = 0; i < bytes.length; i += 4) {
            let pixelMax = Math.abs(bytes[i + 3] - before[i + 3])
            sum += pixelMax
            for (let c = 0; c < 3; c++) {
              const delta = Math.abs(bytes[i + c] * bytes[i + 3] / 255 - before[i + c] * before[i + 3] / 255)
              sum += delta
              pixelMax = Math.max(pixelMax, delta)
            }
            max = Math.max(max, pixelMax)
            if (pixelMax > 2) changed++
          }
          Object.assign(result, { meanError: sum / bytes.length, maxError: max, changedPixelRatio: changed / (bytes.length / 4) })
          // Allow tiny GPU interpolation/rounding differences, not a visual redesign.
          if (result.meanError > 0.1 || result.changedPixelRatio > 0.001 || max > 16) report.failures.push(`Pixel regression: ${id}`)
        }
        report.cases.push(result)
      }
      console.log(`Captured ${name}`)
    }
    await page.close()
  }
  if (oldReport && oldReport.cases.length !== report.cases.length) report.failures.push('Reference case count differs')
  await assertStableSource(sourceRoot, currentSourceHash)
  if (legacyOverrides.size) await assertStableSource(sourceRoot, measuredSourceHash, legacyOverrides)
  if (snapshotHash) await assertStableSource(join(baseline, 'src'), snapshotHash)
  if (baseline) await verifyBaseline(baseline, { allowLegacy: true })
  if (JSON.stringify(fixtures) !== JSON.stringify(await fileHashes(projectRoot, fixturePaths))) throw new Error('Quality fixtures changed during capture')
  await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2) + '\n')
  console.log(`${report.cases.length} images; ${report.failures.length} failures`)
  if (reference) console.log(`Worst mean error: ${Math.max(...report.cases.map(c => c.meanError)).toFixed(5)} / 255`)
  if (report.failures.length) { console.error(report.failures); process.exitCode = 1 }
} finally {
  await browser?.close()
  await server.close()
}
