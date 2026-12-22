// node scripts/relief-benchmark.mjs OUT BASELINE [more.svg ...]
// Compare the separate-channel bake with the combined mask on real Chrome rasters.
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { chromeFlags, launchChrome } from './lib/browser.mjs'
import { assertFreshReport, assertStableSource, sourceHash, verifyBaseline } from './lib/performance-baseline.mjs'

const [out, baseline, ...files] = process.argv.slice(2)
if (!out || !baseline) throw Error('Expected an output directory, a source snapshot and optional SVG files')
const rounds = Number(process.env.PROFILE_ROUNDS ?? 6)
if (!Number.isInteger(rounds) || rounds < 2) throw Error('Use at least two alternating rounds')
const manifest = await verifyBaseline(baseline)
const candidate = await sourceHash('src')
await assertFreshReport(out)
await mkdir(out, { recursive: true })
const fixture = (name, content) => [
  name,
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${content}</svg>`,
]
const cases = [
  fixture(
    'overprint',
    `<rect x="4" y="4" width="92" height="92" rx="8" data-relief="raised"/>
    <path fill="none" stroke="red" stroke-width="3.7" d="M12 20L87 75Q20 96 14 46Z" data-material="accent"/>`,
  ),
  fixture(
    'rosette',
    `<defs><path id="petal" data-relief="raised" d="M50 49Q27 18 50 4Q73 18 50 49Z"
    fill="green" stroke="gold" stroke-width="1.5"/></defs>` +
      Array.from({ length: 12 }, (_, i) => `<use href="#petal" transform="rotate(${30 * i} 50 50)"/>`).join(''),
  ),
  fixture(
    'fine-slits',
    `<circle cx="50" cy="50" r="47" data-relief="raised" stroke="red" stroke-width="2"/>
    <path fill="none" stroke="navy" data-stroke-relief="inset" data-material="metal"
      d="M12 48.25L86 37.7M15 55.5L83 44M25 62L79 58" stroke-width=".32"/>`,
  ),
  fixture(
    'wire-only',
    `<path fill="none" stroke="gold" stroke-width="1.65"
    d="M7 45Q10 5 50 50T93 45Q85 88 50 50T7 45Z"/>`,
  ),
  ...(await Promise.all(files.map(async (file) => [basename(file), await readFile(file, 'utf8')]))),
]
const report = { baseline: manifest.sourceSha256, candidate, rounds, warmups: 2, cases: [] }
const browser = await launchChrome(chromeFlags.gpu)
try {
  const page = await browser.newPage()
  report.chrome = browser.version()
  report.gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    return gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
  })
  for (const [globalName, dir] of [
    ['before', resolve(baseline, 'src')],
    ['after', resolve('src')],
  ]) {
    const result = await build({
      stdin: {
        resolveDir: dir,
        contents: `
      export {bake} from './bake/bake'
      export {prepareSvg} from './svg/prepare'
      export {resolveOptions} from './options'
      export {rasterizeSvg} from './svg/rasterize'
      export {maskChannel} from './bake/masks'
    `,
      },
      bundle: true,
      globalName,
      write: false,
    })
    await page.addScriptTag({ content: result.outputFiles[0].text })
  }
  console.log('Fixture, size, original false edges, cutoff lost edges, combined pixel differences')
  // Also measure the first supplied SVG at full resolution.
  const primary = files.length ? basename(files[0]) : undefined
  for (const [name, svg] of cases) {
    for (const size of name === primary ? [256, 512, 1024, 2048] : [256, 512, 1024]) {
      const result = await page.evaluate(
        async ({ svg, size, rounds, warmups }) => {
          const options = { svg, rim: 0.013, relief: { depth: 0.036, smoothing: 1.12 } }
          async function input(lib) {
            const { params, prepare } = lib.resolveOptions(options).bake
            const prepared = lib.prepareSvg(svg, prepare, size)
            const masks = { size, params }
            for (const key of ['roles', 'slotsA', 'slotsB', 'albedo']) {
              masks[key] = await lib.rasterizeSvg(prepared[key], size, key === 'albedo' ? undefined : '#000')
            }
            return { masks, prepared }
          }
          const old = await input(before)
          const current = await input(after)
          // Independent stencil: render the old pass with both raised paints red.
          // Inset blue and flat black contribute nothing to its red channel.
          const reference = await before.rasterizeSvg(old.prepared.roles.replaceAll('#00ff00', '#ff0000'), size, '#000')
          const channel = after.maskChannel('slotsB', 'elevated')
          const errors = Array.from({ length: 3 }, () => ({ falseEdges: 0, lostEdges: 0, differingPixels: 0 }))
          const { roles } = old.masks
          for (let i = 0; i < roles.length; i += 4) {
            const sum = Math.min(255, roles[i] + roles[i + 1])
            const target = reference[i]
            const values = [sum, sum >= 254 ? 255 : sum, current.masks.slotsB[i + channel]]
            for (let j = 0; j < 3; j++) {
              if (target === 255 && values[j] < 255) errors[j].falseEdges++
              if (target < 255 && values[j] === 255) errors[j].lostEdges++
              if (target !== values[j]) errors[j].differingPixels++
            }
          }
          // Keep mask preparation, readback and instrumentation outside the timed region.
          const samples = []
          for (let round = -warmups; round < rounds; round++) {
            const pair = {}
            for (const key of round % 2 ? ['after', 'before'] : ['before', 'after']) {
              const lib = window[key]
              const data = key === 'before' ? old : current
              const start = performance.now()
              const maps = lib.bake(data.masks)
              pair[key] = performance.now() - start
              if (!Number.isFinite(maps.heightScale) || !maps.coverage) throw Error('Invalid surface')
            }
            if (round >= 0) samples.push(pair)
          }
          return { separate: errors[0], snap254: errors[1], combined: errors[2], samples }
        },
        { svg, size, rounds, warmups: report.warmups },
      )
      report.cases.push({ name, size, sha256: createHash('sha256').update(svg).digest('hex'), ...result })
      console.log(name, size, result.separate.falseEdges, result.snap254.lostEdges, result.combined.differingPixels)
    }
  }
  await verifyBaseline(baseline)
  await assertStableSource('src', candidate)
  await writeFile(resolve(out, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
  if (report.cases.some((c) => c.combined.differingPixels))
    throw Error('Combined coverage differs from reference stencil')
} finally {
  await browser.close()
}
