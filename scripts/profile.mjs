// Diagnostic profiling and uninstrumented, paired A/B measurement in Chrome.
// node scripts/profile.mjs artifacts/profile [--baseline artifacts/source-snapshot]
// A baseline directory must contain a complete src/ snapshot, including worker-code.generated.ts.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, relative, join } from 'node:path'
import os from 'node:os'
import { assertFreshReport, assertStableSource, fileHashes, sourceHash, verifyBaseline } from './lib/performance-baseline.mjs'

const root = fileURLToPath(new URL('../playground', import.meta.url))
const sourceRoot = fileURLToPath(new URL('../src', import.meta.url))
const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
const output = args[0] || 'artifacts/profile'
const baselineFlag = args.indexOf('--baseline')
const baseline = baselineFlag >= 0 ? args[baselineFlag + 1] : null
if (baselineFlag >= 0 && !baseline) throw new Error('--baseline requires a source snapshot directory')
const rounds = Number(process.env.PROFILE_ROUNDS || 6)
if (!Number.isInteger(rounds) || rounds < 1) throw new Error('PROFILE_ROUNDS must be a positive integer')
const workloads = [
  { name: 'single', count: 1, size: 320, dpr: 1 },
  { name: 'gallery', count: 9, size: 110, dpr: 1 },
  { name: 'many', count: 57, size: 110, dpr: 1 },
  { name: 'large', count: 9, size: 640, dpr: 1 },
]
const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * p) - 1)]
const stats = values => ({ count: values.length, median: percentile(values, 0.5), p95: percentile(values, 0.95), min: Math.min(...values), max: Math.max(...values) })
function summarizeProfile(profile) {
  const nodes = new Map(profile.nodes.map(node => [node.id, node.callFrame]))
  const times = new Map()
  for (let i = 0; i < (profile.samples?.length || 0); i++) {
    const frame = nodes.get(profile.samples[i])
    const key = `${frame.functionName || '(anonymous)'} ${frame.url}:${frame.lineNumber + 1}`
    times.set(key, (times.get(key) || 0) + profile.timeDeltas[i] / 1000)
  }
  return [...times].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([frame, sampledSelfMs]) => ({ frame, sampledSelfMs }))
}
const servers = []
let browser
const report = { schemaVersion: 2, date: new Date().toISOString(), rounds, workloads,
  machine: { platform: os.platform(), release: os.release(), arch: os.arch(), cpu: os.cpus()[0]?.model, logicalCpus: os.cpus().length },
  sources: {}, measurements: [], diagnostics: [] }
try {
  await assertFreshReport(output)
  report.baselineManifest = baseline ? await verifyBaseline(baseline, { allowLegacy: true }) : null
  report.fixtures = await fileHashes(projectRoot, ['playground/performance.js', 'playground/fixtures'])
  await mkdir(output, { recursive: true })
  for (const variant of baseline ? ['baseline', 'candidate'] : ['candidate']) {
    const dir = variant === 'baseline' ? resolve(baseline, 'src') : sourceRoot
    report.sources[variant] = { directory: dir, sha256: await sourceHash(dir) }
    const server = await createServer({ configFile: `${root}/vite.config.ts`, logLevel: 'error',
      server: { port: variant === 'baseline' ? 5196 : 5195, strictPort: true, hmr: false,
        headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } },
      plugins: variant === 'baseline' ? [{ name: 'profile-baseline', enforce: 'pre', async load(id) {
        const path = id.split('?')[0]
        if (!path.startsWith(sourceRoot + '/')) return null
        return readFile(join(dir, relative(sourceRoot, path)), 'utf8')
      } }] : [],
    })
    servers.push({ variant, server })
    await server.listen()
  }
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
  report.browser = browser.version()
  async function run(variant, workload, diagnostic, round) {
    const server = servers.find(s => s.variant === variant).server
    const context = await browser.newContext({ viewport: { width: 1400, height: 1100 }, deviceScaleFactor: workload.dpr })
    try {
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
      await page.goto(`http://localhost:${server.config.server.port}/performance.html`)
      // Module download/transform is excluded. Startup measures constructor ->
      // ready directly in-page, with fresh library caches for each new context.
      await page.evaluate(async () => { window.fixture = await import('/performance.js') })
      const cdp = diagnostic ? await context.newCDPSession(page) : null
      if (diagnostic) {
        await page.evaluate(() => { window.diagnostics = window.fixture.installDiagnostics() })
        await cdp.send('Profiler.enable')
        await cdp.send('Performance.enable')
        await cdp.send('Profiler.setSamplingInterval', { interval: 500 })
        await cdp.send('Profiler.start')
      }
      const startup = await page.evaluate(config => window.fixture.setup(config), workload)
      if (startup.outputSize.some(value => value !== workload.size * workload.dpr)) throw new Error('Actual backing dimensions do not match workload')
      if (diagnostic) {
        const { profile } = await cdp.send('Profiler.stop')
        await writeFile(`${output}/${variant}-${workload.name}-startup.cpuprofile`, JSON.stringify(profile))
        startup.cpuProfileTop = summarizeProfile(profile)
        await page.evaluate(() => window.diagnostics.setPhase('redraw'))
        await cdp.send('Profiler.start')
      }
      const normal = await page.evaluate(diagnostic => window.fixture.runFrames({ frames: diagnostic ? 20 : 60, warmup: diagnostic ? 5 : 15 }), diagnostic)
      if (diagnostic) {
        const { profile } = await cdp.send('Profiler.stop')
        await writeFile(`${output}/${variant}-${workload.name}-redraw.cpuprofile`, JSON.stringify(profile))
        const detail = await page.evaluate(() => window.diagnostics.finish())
        const { metrics } = await cdp.send('Performance.getMetrics')
        const summary = {}
        for (const event of detail.events) {
          const key = `${event.phase}/${event.name}`
          ;(summary[key] ??= []).push(event.durationMs)
        }
        const gpu = {}
        for (const event of detail.gpu) (gpu[`${event.phase}/${event.name}`] ??= []).push(event.durationMs)
        const result = { variant, workload: workload.name, startup, cdpMetrics: Object.fromEntries(metrics.map(m => [m.name, m.value])), cpuProfileTop: summarizeProfile(profile),
          phases: Object.fromEntries(Object.entries(summary).map(([key, values]) => [key, { ...stats(values), sumMs: values.reduce((a, b) => a + b, 0) }])),
          gpu: Object.fromEntries(Object.entries(gpu).map(([key, values]) => [key, stats(values)])),
          gpuTimerSupported: detail.gpuTimerSupported, discardedDisjointQueries: detail.discardedDisjointQueries, timedOutQueries: detail.timedOutQueries }
        await writeFile(`${output}/${variant}-${workload.name}-events.json`, JSON.stringify(detail))
        report.diagnostics.push(result)
      } else {
        // Synchronized stress cost is a separate pass, not presented as frame rate.
        const synchronized = await page.evaluate(() => window.fixture.runFrames({ frames: 45, warmup: 5, synchronize: true }))
        report.measurements.push({ variant, workload: workload.name, round, startup, normal, synchronized,
          summary: { submitMs: stats(normal.map(s => s.submitMs)), rafIntervalMs: stats(normal.map(s => s.rafIntervalMs)),
            synchronizedMs: stats(synchronized.map(s => s.totalMs)), syncWaitMs: stats(synchronized.map(s => s.syncMs)) } })
      }
      await page.evaluate(() => window.fixture.checkErrors())
      if (errors.length) throw new Error(errors.join('\n'))
      console.log(`${variant} ${workload.name} ${diagnostic ? 'diagnostic' : `round ${round + 1}`} ready=${startup.readyMs.toFixed(1)}ms ${startup.outputSize.join('×')}`)
    } finally { await context.close() }
  }
  // Warm Vite transforms and shader disk caches equally; no warm-up results count.
  for (const { variant } of servers) {
    await run(variant, workloads[0], false, -1)
    report.measurements.pop()
  }
  for (let round = 0; round < rounds; round++) {
    // Alternate order to reduce systematic thermal/cache/time bias.
    const order = round % 2 ? [...servers].reverse() : servers
    for (const workload of workloads) for (const { variant } of order) await run(variant, workload, false, round)
  }
  // Profiling wrappers and CDP sampling never run in timing measurements.
  for (const { variant } of servers) for (const workload of workloads) await run(variant, workload, true, 0)
  report.summary = workloads.map(workload => ({ workload: workload.name, variants: Object.fromEntries(servers.map(({ variant }) => {
    const runs = report.measurements.filter(r => r.variant === variant && r.workload === workload.name)
    return [variant, { readyMs: stats(runs.map(r => r.startup.readyMs)),
      submitMedianMs: stats(runs.map(r => r.summary.submitMs.median)),
      rafP95Ms: stats(runs.map(r => r.summary.rafIntervalMs.p95)),
      synchronizedMedianMs: stats(runs.map(r => r.summary.synchronizedMs.median)) }]
  })) }))
  if (baseline) report.paired = workloads.map(workload => {
    const pairs = Array.from({ length: rounds }, (_, round) => {
      const a = report.measurements.find(r => r.variant === 'baseline' && r.workload === workload.name && r.round === round)
      const b = report.measurements.find(r => r.variant === 'candidate' && r.workload === workload.name && r.round === round)
      if (a.startup.gpu !== b.startup.gpu || String(a.startup.outputSize) !== String(b.startup.outputSize) || String(a.startup.mapSizes) !== String(b.startup.mapSizes)) throw new Error('A/B workload or GPU mismatch')
      return { round, readyChangePercent: (b.startup.readyMs / a.startup.readyMs - 1) * 100,
        synchronizedChangePercent: (b.summary.synchronizedMs.median / a.summary.synchronizedMs.median - 1) * 100 }
    })
    return { workload: workload.name, pairs, readyChangePercent: stats(pairs.map(p => p.readyChangePercent)), synchronizedChangePercent: stats(pairs.map(p => p.synchronizedChangePercent)) }
  })
  for (const source of Object.values(report.sources)) {
    await assertStableSource(source.directory, source.sha256)
    source.afterSha256 = await sourceHash(source.directory)
  }
  if (baseline) await verifyBaseline(baseline, { allowLegacy: true })
  if (JSON.stringify(report.fixtures) !== JSON.stringify(await fileHashes(projectRoot, ['playground/performance.js', 'playground/fixtures']))) {
    throw new Error('Profiling fixtures changed during measurement')
  }
  await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report.summary, null, 2))
} finally {
  await browser?.close()
  for (const { server } of servers) await server.close()
}
