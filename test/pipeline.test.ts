import { expect, it, vi } from 'vitest'
import { resolveOptions } from '../src/options'

const bakeAsync = vi.hoisted(() => vi.fn(async () => ({ surface: new Float32Array(4), albedo: new Uint8Array(4), weights: new Uint8Array(4) })))
vi.mock('../src/bake/client', () => ({ bakeAsync }))
vi.mock('../src/svg/prepare', () => ({
  prepareSvg: () => ({ roles: '', slotsA: '', slotsB: '', albedo: '' }),
  isStaticArtwork: () => true,
}))
vi.mock('../src/svg/rasterize', () => ({ rasterizeSvg: async () => new Uint8ClampedArray(4) }))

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
