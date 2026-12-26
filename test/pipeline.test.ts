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
  expect(request.matchesEnamelEdit(installed.key, bake.params, false)).toBe(true)
  expect(request.matchesEnamelEdit(installed.key, bake.params, true)).toBe(false)
  for (const other of [
    reliefMaps('<svg id="b"/>', edit, 256),
    reliefMaps(svg, edit, 512),
    reliefMaps(svg, resolveOptions({ svg, relief, frame: 'circle' }).bake, 256),
    reliefMaps(svg, resolveOptions({ svg, relief, rim: 0.1 }).bake, 256),
    reliefMaps(svg, resolveOptions({ svg, relief: { ...relief, depth: 0.1 } }).bake, 256),
  ]) expect(other.matchesEnamelEdit(installed.key, bake.params, false)).toBe(false)
  const withDome = resolveOptions({ svg, relief: { ...relief, enamelDome: 0.3 } }).bake
  const active = reliefMaps(svg, withDome, 256)
  expect(active.matchesEnamelEdit(request.key, edit.params, true)).toBe(false)
  expect(request.matchesEnamelEdit(active.key, withDome.params, true)).toBe(false)
})
