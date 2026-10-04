// Comparable Chrome runs: cold readiness, warm redraw cost, shared context count.
// Usage: node scripts/benchmark.mjs [output.json]
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { assertStableSource, fileHashes, sourceHash, verifyBaseline } from './lib/performance-baseline.mjs'
const root = fileURLToPath(new URL('../playground', import.meta.url))
// Optional snapshot directory for A/B runs without changing working sources.
const baseline = process.env.BADGE_BASELINE_DIR
const fullSnapshot = baseline && existsSync(`${baseline}/src`)
const sourceRoot = fileURLToPath(new URL('../src', import.meta.url))
const projectRoot = fileURLToPath(new URL('../', import.meta.url))
if (baseline) await verifyBaseline(baseline, { allowLegacy: true })
const currentSourceHash = await sourceHash(sourceRoot)
const snapshotHash = fullSnapshot ? await sourceHash(join(baseline, 'src')) : null
const fixturePaths = ['playground/gallery.ts', 'playground/fixtures']
const fixtures = await fileHashes(projectRoot, fixturePaths)
if (process.argv[2] && existsSync(process.argv[2])) throw new Error('Benchmark output already exists; choose a fresh file.')
const overrides = new Map(['render/shaders.ts', 'render/renderer.ts', 'environment.ts', 'materials.ts'].map(path => [
  fileURLToPath(new URL(`../src/${path}`, import.meta.url)), path.split('/').pop(),
]))
const legacyOverrides = baseline && !fullSnapshot ? new Map([...overrides].map(([target, name]) => [relative(sourceRoot, target).split('\\').join('/'), join(baseline, name)])) : new Map()
const measuredSourceHash = snapshotHash ?? await sourceHash(sourceRoot, legacyOverrides)
const server = await createServer({
  configFile: `${root}/vite.config.ts`, logLevel: 'error',
  server: { port: 5198, strictPort: true, hmr: false },
  plugins: baseline ? [{
    name: 'benchmark-baseline', enforce: 'pre',
    load(id) {
      const path = id.split('?')[0]
      if (fullSnapshot && path.startsWith(sourceRoot + '/')) return readFile(join(baseline, 'src', relative(sourceRoot, path)), 'utf8')
      const file = overrides.get(path); return file ? readFile(`${baseline}/${file}`, 'utf8') : null
    },
  }] : [],
})
let browser
const results = []
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
  for (let run = 0; run < 5; run++) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1100 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.addInitScript(() => {
      window.__contexts = 0
      window.__draws = 0
      window.__triangles = 0
      window.__longTasks = []
      if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) window.__longTasks.push(entry.duration)
        }).observe({ type: 'longtask', buffered: true })
      }
      const draw = WebGL2RenderingContext.prototype.drawElements
      WebGL2RenderingContext.prototype.drawElements = function (mode, count, ...args) {
        window.__draws++
        if (mode === this.TRIANGLES) window.__triangles += count / 3
        return draw.call(this, mode, count, ...args)
      }
      const get = HTMLCanvasElement.prototype.getContext
      const seen = new WeakSet()
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        const result = get.call(this, type, ...args)
        if (type === 'webgl2' && result && !seen.has(this)) { seen.add(this); window.__contexts++ }
        return result
      }
    })
    await page.goto('http://localhost:5198/gallery.html?size=110')
    await page.waitForFunction(() => window.__ready)
    const result = await page.evaluate(async () => {
      const coldMs = performance.now()
      const Badge = window.__badges[0].constructor
      const grid = document.getElementById('grid')
      const all = [...window.__badges]
      const svgs = ['rainbow', 'parks', 'lightning', 'trophy', 'heart', 'planet']
      const start = performance.now()
      for (let i = 0; i < 48; i++) {
        const host = document.createElement('div')
        host.style.cssText = 'width:110px;height:110px'
        grid.appendChild(host)
        all.push(new Badge(host, { svg: `/fixtures/svgs/${svgs[i % 6]}.svg` }))
      }
      await Promise.all(all.map(b => b.ready))
      const batchMs = performance.now() - start
      // Force every instance visible for a deliberately heavier all-badge redraw.
      // Runtime-private fields are accessible in this development-only harness.
      const times = []
      let drawCallsPerRedraw = 0
      let trianglesPerRedraw = 0
      for (let f = -5; f < 45; f++) {
        await new Promise(requestAnimationFrame)
        const drawStart = window.__draws
        const triangleStart = window.__triangles
        const t = performance.now()
        for (const b of all) {
          b.visible = true
          b.resolved.render.pose.yaw = -8 + Math.sin(f * 0.15) * 16
          b.renderNow()
        }
        // Flush the shared context so this measures completed draws, not just submission.
        const gl = all[0].renderer.gl
        gl.readPixels(55, 55, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
        if (f >= 0) times.push(performance.now() - t)
        drawCallsPerRedraw = window.__draws - drawStart
        trianglesPerRedraw = window.__triangles - triangleStart
      }
      times.sort((a,b) => a-b)
      const gl = all[0].renderer.gl
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      // Let observer/scheduler notifications settle before testing idle work.
      await new Promise(resolve => setTimeout(resolve, 200))
      const idleStart = window.__draws
      await new Promise(resolve => setTimeout(resolve, 300))
      const idleDrawCalls = window.__draws - idleStart
      return { coldMs, batchMs, drawCallsPerRedraw, trianglesPerRedraw, idleDrawCalls,
        longTasks: window.__longTasks.length, maxLongTaskMs: Math.max(0, ...window.__longTasks), redrawMedianMs: times[22], redrawP95Ms: times[42], badges: all.length, contexts: window.__contexts, renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : 'unknown' }
    })
    if (errors.length) throw new Error(errors.join('\n'))
    if (result.contexts !== 1 || result.idleDrawCalls !== 0) throw new Error('Shared-context or idle-rendering regression')
    results.push(result)
    await page.close()
  }
  const median = key => [...results].map(r => r[key]).sort((a,b) => a-b)[2]
  await assertStableSource(sourceRoot, currentSourceHash)
  if (legacyOverrides.size) await assertStableSource(sourceRoot, measuredSourceHash, legacyOverrides)
  if (snapshotHash) await assertStableSource(join(baseline, 'src'), snapshotHash)
  if (baseline) await verifyBaseline(baseline, { allowLegacy: true })
  if (JSON.stringify(fixtures) !== JSON.stringify(await fileHashes(projectRoot, fixturePaths))) throw new Error('Benchmark fixtures changed during measurement')
  const report = { sourceSha256: measuredSourceHash,
    sourceKind: fullSnapshot ? 'snapshot' : legacyOverrides.size ? 'mixed-legacy' : 'current',
    legacyOverrides: Object.fromEntries(legacyOverrides), fixtures, workload: { initialBadges: 9, addedBadges: 48, cssSize: 110, deviceScaleFactor: 1, warmupFrames: 5, measuredFrames: 45, gpuSynchronized: true }, browser: browser.version(), runs: results, median: Object.fromEntries(['coldMs', 'batchMs', 'redrawMedianMs', 'redrawP95Ms', 'drawCallsPerRedraw', 'trianglesPerRedraw', 'idleDrawCalls', 'maxLongTaskMs'].map(k => [k, median(k)])) }
  console.log(JSON.stringify(report, null, 2))
  if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(report, null, 2) + '\n')
} finally {
  await browser?.close()
  await server.close()
}
