import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { resolveOptions } from '../src/options'
import type { BadgeOptions } from '../src/types'

const bakeAsync = vi.hoisted(() => vi.fn())
const prepareSvg = vi.hoisted(() => vi.fn())
const rasterizeSvg = vi.hoisted(() => vi.fn())
vi.mock('../src/bake/client', () => ({ bakeAsync }))
vi.mock('../src/svg/prepare', () => ({ prepareSvg, isStaticArtwork: (svg: string) => !svg.includes('currentColor') }))
vi.mock('../src/svg/rasterize', () => ({ rasterizeSvg }))

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  bakeAsync.mockReset().mockImplementation(async () => ({ surface: new Float32Array(4), albedo: new Uint8Array(4), weights: new Uint8Array(4) }))
  prepareSvg.mockReset().mockReturnValue({ roles: '', slotsA: '', slotsB: '', albedo: '' })
  rasterizeSvg.mockReset().mockImplementation(async () => new Uint8ClampedArray(4))
})
afterEach(() => vi.useRealTimers())

/** A fresh pipeline, as `bake(options, size)`. */
async function pipeline() {
  const { reliefMaps } = await import('../src/pipeline')
  return (options: Partial<BadgeOptions> = {}, size = 256) => {
    const svg = String(options.svg ?? '<svg/>')
    return reliefMaps(svg, resolveOptions({ svg, ...options }).bake, size).bake()
  }
}

it('bakes the same artwork and settings once, and different settings separately', async () => {
  const { reliefMaps } = await import('../src/pipeline')
  const gold = resolveOptions({ svg: '<svg/>' })
  const deep = resolveOptions({ svg: '<svg/>', relief: { depth: 0.1 } })
  const a = reliefMaps('<svg/>', gold.bake, 256)
  const b = reliefMaps('<svg/>', gold.bake, 256)
  expect(b.key).toBe(a.key)
  expect(await b.bake()).toBe(await a.bake())
  expect(bakeAsync).toHaveBeenCalledOnce()
  const c = reliefMaps('<svg/>', deep.bake, 256)
  expect(c.key).not.toBe(a.key)
  await c.bake()
  expect(bakeAsync).toHaveBeenCalledTimes(2)
})

it('rasterizes once for relief changes, also while the first bake is pending', async () => {
  const bake = await pipeline()
  await Promise.all([bake(), bake({ relief: { depth: 0.1 } }), bake({ rim: 0.1 })])
  await bake({ fillHoles: false })
  expect(prepareSvg).toHaveBeenCalledOnce()
  expect(rasterizeSvg).toHaveBeenCalledTimes(4)
  expect(bakeAsync.mock.calls.map(([input]) => [input.params.depth, input.params.rim, input.params.fillHoles])).toEqual([
    [0.05, 0.03, true], [0.1, 0.03, true], [0.05, 0.1, true], [0.05, 0.03, false],
  ])
})

it.each<[string, Partial<BadgeOptions>, number?]>([
  ['svg', { svg: '<svg id="b"/>' }],
  ['color', { color: '#f00' }],
  ['frame', { frame: 'circle' }],
  ['mode', { mode: 'embossed' }],
  ['outline', { outline: 0.05 }],
  ['metal colour source', { metal: { useSvgColor: true } }],
  ['size', {}, 512],
])('rasterizes again for a different %s', async (field, options, size) => {
  const bake = await pipeline()
  const source = field === 'color' ? { svg: '<svg><path fill="currentColor"/></svg>' } : {}
  await bake(source)
  await bake({ ...source, ...options }, size)
  expect(prepareSvg).toHaveBeenCalledTimes(2)
  expect(rasterizeSvg).toHaveBeenCalledTimes(8)
})

it('does not keep rasters above 512 px', async () => {
  const bake = await pipeline()
  for (const size of [512, 513]) for (const depth of [0.1, 0.2]) await bake({ relief: { depth } }, size)
  expect(prepareSvg.mock.calls.map(([, , size]) => size)).toEqual([512, 513, 513])
})

it.each([
  '<text>Badge</text>', '<style>path {fill: blue}</style>', '<svg:text/>',
  '<path fill="var(--paint)"/>', '<rect width="1rem"/>', '<rect height="2dvh"/>',
  '<rect width="1vw"/>', '<rect style="opacity:var(--alpha)"/>',
  '<rect style="fill:--badge-ink()"/>', '<path fill="--色()"/>',
  '<rect style="fill:if(style(--hidden: 1): transparent; else: red)"/>',
  '<rect style="opacity:IF(media(width > 500px): 0; else: 1)"/>',
  '<rect style="fill:attr(data-ink, red)"/>',
])('rechecks page-dependent artwork with %s', async (element) => {
  const bake = await pipeline()
  const svg = `<svg>${element}</svg>`
  await bake({ svg })
  await bake({ svg, relief: { depth: 0.1 } })
  expect(prepareSvg).toHaveBeenCalledTimes(2)
})

it('keeps raster reuse for comments and double hyphens in IDs', async () => {
  const bake = await pipeline()
  const svg = '<svg><!-- Exported (1.0) --><path id="--mark" fill="url(#badge--ink)"/></svg>'
  await bake({ svg })
  await bake({ svg, rim: 0.1 })
  expect(rasterizeSvg).toHaveBeenCalledTimes(4)
})

it('does not extend a small entry while baking large artwork', async () => {
  const bake = await pipeline()
  await bake()
  await vi.advanceTimersByTimeAsync(900)
  await bake({}, 640)
  await vi.advanceTimersByTimeAsync(101)
  await bake({ relief: { depth: 0.1 } })
  expect(prepareSvg).toHaveBeenCalledTimes(3)
})

it('keeps the rasters of one artwork', async () => {
  const bake = await pipeline()
  await bake()
  await bake({ svg: '<svg id="b"/>' })
  await bake({ relief: { depth: 0.1 } })
  expect(prepareSvg).toHaveBeenCalledTimes(3)
})

it('drops the rasters a second after the last bake ends', async () => {
  const bake = await pipeline()
  await bake()
  await vi.advanceTimersByTimeAsync(999)
  bakeAsync.mockImplementationOnce(() => new Promise((resolve) => setTimeout(resolve, 9000, { surface: [], albedo: [], weights: [] })))
  const slow = bake({ relief: { depth: 0.1 } })
  await vi.advanceTimersByTimeAsync(9000)
  await slow
  await vi.advanceTimersByTimeAsync(999)
  await bake({ relief: { depth: 0.11 } })
  expect(prepareSvg).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1000)
  await bake({ relief: { depth: 0.12 } })
  expect(prepareSvg).toHaveBeenCalledTimes(2)
})

it('retries after a failed preparation or raster', async () => {
  const bake = await pipeline()
  prepareSvg.mockImplementationOnce(() => { throw new Error('bad svg') })
  await expect(bake()).rejects.toThrow('bad svg')
  rasterizeSvg.mockRejectedValueOnce(new Error('no image'))
  await expect(bake()).rejects.toThrow('no image')
  await expect(bake()).resolves.toBeDefined()
  expect(prepareSvg).toHaveBeenCalledTimes(3)
})

it('ignores a late failure after different artwork has replaced the entry', async () => {
  const bake = await pipeline()
  let reject!: (error: Error) => void
  rasterizeSvg.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail }))
  const first = bake()
  const svg = '<svg id="new"/>'
  await bake({ svg })
  reject(new Error('failed to decode'))
  await expect(first).rejects.toThrow('failed to decode')
  await bake({ svg, relief: { depth: 0.1 } })
  expect(prepareSvg).toHaveBeenCalledTimes(2)
})

it.each([
  'inherit', '  InHeRiT  ', 'currentColor', '\tCURRENTcolor\n', 'unset', 'revert', 'revert-layer', 'initial',
  'var(--badge-color)', 'color-mix(in srgb, currentColor, red)', 'attr(data-color type(<color>))',
  'if(media(width > 500px): red; else: transparent)', '--badge-ink()',
])('rechecks page-dependent configured color %s', async (color) => {
  const bake = await pipeline()
  await bake({ color })
  await bake({ color, rim: 0.1 })
  expect(prepareSvg).toHaveBeenCalledTimes(2)
})

it.each([undefined, '#f00', 'red', 'rgb(1 2 3)'])('reuses currentColor artwork with fixed color %s', async (color) => {
  const bake = await pipeline()
  const svg = '<svg><rect width="10" height="10" fill="currentColor"/></svg>'
  await bake({ svg, color })
  await bake({ svg, color, relief: { depth: 0.1 } })
  expect(rasterizeSvg).toHaveBeenCalledTimes(4)
})

it('expires on access even if a background tab has delayed the timer', async () => {
  const bake = await pipeline()
  await bake()
  vi.setSystemTime(Date.now() + 1001)
  await bake({ rim: 0.1 })
  expect(prepareSvg).toHaveBeenCalledTimes(2)
})

it('keeps shared rasters until the last concurrent bake finishes', async () => {
  const bake = await pipeline()
  let finish!: () => void
  bakeAsync.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ surface: [], albedo: [], weights: [] }) }))
  const slow = bake()
  await bake({ rim: 0.1 })
  await vi.advanceTimersByTimeAsync(1001)
  await bake({ rim: 0.2 })
  finish()
  await slow
  expect(prepareSvg).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1000)
  await bake({ rim: 0.3 })
  expect(prepareSvg).toHaveBeenCalledTimes(2)
})

it('retries a failed shared raster once for all waiting bakes', async () => {
  const bake = await pipeline()
  rasterizeSvg.mockRejectedValueOnce(new Error('decode failed'))
  const pair = () => Promise.allSettled([bake(), bake({ rim: 0.1 })])
  expect((await pair()).map(r => r.status)).toEqual(['rejected', 'rejected'])
  expect((await pair()).map(r => r.status)).toEqual(['fulfilled', 'fulfilled'])
  expect(prepareSvg).toHaveBeenCalledTimes(2)
  expect(rasterizeSvg).toHaveBeenCalledTimes(8)
})
it('ignores only unused enamel controls when comparing with the installed bake', async () => {
  const { reliefMaps } = await import('../src/pipeline')
  const svg = '<svg/>'
  const { bake } = resolveOptions({ svg })
  const installed = reliefMaps(svg, bake, 256)
  const relief = { enamelLevel: 0.5, enamelDome: 0, domeWidth: 0.1 }
  const edit = resolveOptions({ svg, relief }).bake
  const request = reliefMaps(svg, edit, 256)
  const inset = { hasInset: true, heightScale: bake.params.depth }
  const plain = { ...inset, hasInset: false }
  expect(request.matchesInstalled(installed.key, bake.params, plain)).toBe(true)
  expect(request.matchesInstalled(installed.key, bake.params, inset)).toBe(false)
  for (const other of [
    reliefMaps('<svg id="b"/>', edit, 256),
    reliefMaps(svg, edit, 512),
    reliefMaps(svg, resolveOptions({ svg, relief, frame: 'circle' }).bake, 256),
    reliefMaps(svg, resolveOptions({ svg, relief, rim: 0.1 }).bake, 256),
    reliefMaps(svg, resolveOptions({ svg, relief: { ...relief, depth: 0.1 } }).bake, 256),
  ]) expect(other.matchesInstalled(installed.key, bake.params, plain)).toBe(false)
  const withDome = resolveOptions({ svg, relief: { ...relief, enamelDome: 0.3 } }).bake
  const active = reliefMaps(svg, withDome, 256)
  expect(active.matchesInstalled(request.key, edit.params, inset)).toBe(false)
  expect(request.matchesInstalled(active.key, withDome.params, inset)).toBe(false)
})

it('reuses an unclamped wire height up to and including either new depth limit', async () => {
  const { reliefMaps } = await import('../src/pipeline')
  const svg = '<svg/>'
  const { bake } = resolveOptions({ svg })
  const installed = reliefMaps(svg, bake, 256)
  const matches = (depth: number, heightScale = 0.025) => {
    const edit = resolveOptions({ svg, relief: { depth } }).bake
    return reliefMaps(svg, edit, 256).matchesInstalled(installed.key, bake.params, { hasInset: true, heightScale })
  }
  expect(matches(0.025)).toBe(true)
  expect(matches(0.125)).toBe(true)
  expect(matches(0.025 - Number.EPSILON)).toBe(false)
  expect(matches(0.125 + Number.EPSILON)).toBe(false)
  // At either old limit, the actual tube scale is unknown.
  expect(matches(0.04, bake.params.depth * 0.2)).toBe(false)
  expect(matches(0.06, bake.params.depth)).toBe(false)
})

it('checks the rest of the bake key even when a depth edit preserves wire height', async () => {
  const { reliefMaps } = await import('../src/pipeline')
  const svg = '<svg/>'
  const { bake } = resolveOptions({ svg })
  const installed = reliefMaps(svg, bake, 256)
  const relief = { depth: 0.04, enamelLevel: 0.6 }
  const edit = resolveOptions({ svg, relief }).bake
  const plain = { hasInset: false, heightScale: 0.025 }
  const request = reliefMaps(svg, edit, 256)
  expect(request.matchesInstalled(installed.key, bake.params, plain)).toBe(true)
  expect(request.matchesInstalled(installed.key, bake.params, { ...plain, hasInset: true })).toBe(false)
  for (const other of [
    reliefMaps('<svg id="b"/>', edit, 256),
    reliefMaps(svg, edit, 512),
    reliefMaps(svg, resolveOptions({ svg, relief: { ...relief, floor: 0.1 } }).bake, 256),
  ]) expect(other.matchesInstalled(installed.key, bake.params, plain)).toBe(false)
  const pillow = resolveOptions({ svg, relief: { profile: 'pillow' } }).bake
  const next = resolveOptions({ svg, relief: { ...relief, profile: 'pillow' } }).bake
  // Normalized pillow depth shares maps. A raw depth change must still fail the wire test.
  expect(next.params.depth).toBe(pillow.params.depth)
  expect(reliefMaps(svg, next, 256).matchesInstalled(reliefMaps(svg, pillow, 256).key, pillow.params, plain)).toBe(true)
  next.params.depth = relief.depth
  expect(reliefMaps(svg, next, 256).matchesInstalled(reliefMaps(svg, pillow, 256).key, pillow.params, plain)).toBe(false)
})
