// Pure CPU bake comparison, separate from GPU/browser timing. Inputs are prepared
// before each timed run; byte hashes verify the complete relief/material output.
// node scripts/bake-profile.mjs artifacts/bake-profile --baseline artifacts/source-snapshot
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir, cpus } from 'node:os'
import { resolve, join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { assertFreshReport, assertStableSource, fileHashes, sourceHash, verifyBaseline } from './lib/performance-baseline.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
const output = args[0] || 'artifacts/bake-profile'
const flag = args.indexOf('--baseline')
const baseline = flag >= 0 ? args[flag + 1] : null
if (flag >= 0 && !baseline) throw new Error('--baseline requires a complete source snapshot')
const phases = args.includes('--phases')
const fixtureFlag = args.indexOf('--fixtures')
const fixtures = fixtureFlag >= 0 ? args[fixtureFlag + 1]?.split(',') : ['ring', 'embossed', 'sparse']
if (!fixtures?.length || fixtures.some(name => !['ring', 'embossed', 'sparse'].includes(name)) || new Set(fixtures).size !== fixtures.length) {
  throw new Error('--fixtures requires unique names from ring,embossed,sparse')
}
const rounds = Number(process.env.PROFILE_ROUNDS || 6)
if (!Number.isInteger(rounds) || rounds < 1) throw new Error('PROFILE_ROUNDS must be a positive integer')
const temporary = await mkdtemp(join(tmpdir(), 'badgecraft-bake-'))
const median = values => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]
const hash = out => createHash('sha256')
  .update(new Uint8Array(out.surface.buffer)).update(out.albedo).update(out.weights)
  .update(JSON.stringify([out.size, out.heightScale, out.coverage])).digest('hex')
function instrumentBake(contents) {
  const markers = [
    ['  const union =', 'channels'], ['  const sd = signedDistance(', 'silhouette'],
    ['  if (rimPx > 0.5)', 'silhouetteDistance'], ['  let hasInset =', 'rim'],
    ['  const dIn =', 'raisedDistance'], ['  const wLocal =', 'enamelDistanceAndBlur'],
    ['  const ridge:', 'wireWidthsAndBlur'], ['  let h: Float32Array', 'median'],
    ['  const scale = size / 512', 'heights'], ['  const near = fastBlur(', 'smoothHeight'],
    ['  const surface =', 'cavityBlurs'], ['  const albedo = new Uint8Array(', 'surfaceAndCavity'],
    ['  const weights = new Uint8Array(', 'albedoDilation'], ['  return { size, surface,', 'weights'],
  ]
  const entry = 'export function bake(input: BakeInput): BakeOutput {'
  if (!contents.includes(entry)) throw new Error('Bake phase instrumentation entry changed')
  contents = `export let phaseTimes: { name: string; durationMs: number }[] = []\n` + contents.replace(entry, `${entry}
    phaseTimes = []
    let phaseStart = performance.now()
    const phase = (name: string) => { const now = performance.now(); phaseTimes.push({name, durationMs: now - phaseStart}); phaseStart = now }
  `)
  for (const [marker, name] of markers) {
    if (!contents.includes(marker)) throw new Error(`Bake phase instrumentation marker changed: ${name}`)
    contents = contents.replace(marker, `  phase(${JSON.stringify(name)})\n${marker}`)
  }
  return contents
}
try {
  await assertFreshReport(output)
  const baselineManifest = baseline ? await verifyBaseline(baseline, { allowLegacy: true }) : null
  const sourceDirectories = { candidate: join(root, 'src'), ...(baseline ? { baseline: resolve(baseline, 'src') } : {}) }
  const sourceHashes = Object.fromEntries(await Promise.all(Object.entries(sourceDirectories).map(async ([name, path]) => [name, await sourceHash(path)])))
  const fixtureHashes = await fileHashes(root, ['test/fixtures/bake-input.ts', 'test/fixtures/bake-cases.ts'])
  await mkdir(output, { recursive: true })
  const variants = []
  for (const variant of baseline ? ['baseline', 'candidate'] : ['candidate']) {
    const source = variant === 'baseline' ? resolve(baseline, 'src/bake/bake.ts') : join(root, 'src/bake/bake.ts')
    const file = join(temporary, `${variant}.mjs`)
    await build({ stdin: { contents: `export { bake${phases ? ', phaseTimes' : ''} } from ${JSON.stringify(source)}; export { ringBadge } from ${JSON.stringify(join(root, 'test/fixtures/bake-input.ts'))}; export { embossedBadge, sparseBadge } from ${JSON.stringify(join(root, 'test/fixtures/bake-cases.ts'))};`, resolveDir: root },
      outfile: file, bundle: true, format: 'esm', platform: 'node', logLevel: 'error',
      plugins: phases ? [{ name: 'bake-phases', setup(build) {
        build.onLoad({ filter: /[\\/]bake[\\/]bake\.ts$/ }, async args => ({
          contents: instrumentBake(await readFile(args.path, 'utf8')), loader: 'ts', resolveDir: dirname(args.path),
        }))
      } }] : [] })
    variants.push({ name: variant, module: await import(pathToFileURL(file).href), sourceSha256: createHash('sha256').update(await readFile(file)).digest('hex') })
  }
  const report = { schemaVersion: 2, date: new Date().toISOString(), runtime: process.version,
    cpu: cpus()[0]?.model, rounds, warmupRounds: 2, sources: Object.fromEntries(variants.map(v => [v.name, v.sourceSha256])), measurements: [], summary: [] }
  Object.assign(report, { sourceHashes, fixtureHashes, fixtures, instrumented: phases, baselineManifest: baselineManifest ? { sourceSha256: baselineManifest.sourceSha256, createdAt: baselineManifest.createdAt } : null })
  for (const fixture of fixtures) {
    for (const size of [256, 512, 1024]) {
      for (const profile of [0, 2]) {
        const input = variants[0].module[`${fixture}Badge`](size)
        input.params.profile = profile
        for (let warm = 0; warm < report.warmupRounds; warm++) for (const variant of variants) variant.module.bake(input)
        let expected
        for (let round = 0; round < rounds; round++) {
          for (const variant of round % 2 ? [...variants].reverse() : variants) {
            const start = performance.now()
            const out = variant.module.bake(input)
            const durationMs = performance.now() - start
            const sha256 = hash(out)
            expected ??= sha256
            if (sha256 !== expected) throw new Error(`Bake bytes changed: ${fixture} ${size}px profile ${profile} ${variant.name}`)
            report.measurements.push({ fixture, size, profile, round, variant: variant.name, durationMs, sha256,
              ...(phases ? { phases: variant.module.phaseTimes } : {}) })
          }
        }
        const runs = report.measurements.filter(r => r.fixture === fixture && r.size === size && r.profile === profile)
        const timings = Object.fromEntries(variants.map(v => [v.name, median(runs.filter(r => r.variant === v.name).map(r => r.durationMs))]))
        const summary = { fixture, size, profile, medianMs: timings, sha256: expected }
        if (phases) summary.phaseMedianMs = Object.fromEntries(variants.map(v => [v.name, Object.fromEntries(runs[0].phases.map(({ name }) => [name,
          median(runs.filter(r => r.variant === v.name).map(r => r.phases.find(p => p.name === name).durationMs))]))]))
        if (baseline) summary.pairedMedianChangePercent = median(Array.from({ length: rounds }, (_, round) => {
          const a = runs.find(r => r.round === round && r.variant === 'baseline')
          const b = runs.find(r => r.round === round && r.variant === 'candidate')
          return (b.durationMs / a.durationMs - 1) * 100
        }))
        report.summary.push(summary)
        console.log(JSON.stringify(summary))
      }
    }
  }
  for (const [name, path] of Object.entries(sourceDirectories)) await assertStableSource(path, sourceHashes[name])
  if (JSON.stringify(await fileHashes(root, Object.keys(fixtureHashes))) !== JSON.stringify(fixtureHashes)) throw new Error('Bake fixtures changed during measurement')
  if (baseline) await verifyBaseline(baseline, { allowLegacy: true })
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n')
} finally {
  await rm(temporary, { recursive: true, force: true })
}
