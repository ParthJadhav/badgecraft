import { expect, it, vi } from 'vitest'
import { resolveOptions } from '../src/options'

const bakeAsync = vi.hoisted(() => vi.fn(async () => ({ surface: new Float32Array(4), albedo: new Uint8Array(4), weights: new Uint8Array(4) })))
vi.mock('../src/bake/client', () => ({ bakeAsync }))
vi.mock('../src/svg/prepare', () => ({ prepareSvg: () => ({ roles: '', slotsA: '', slotsB: '', albedo: '' }) }))
vi.mock('../src/svg/rasterize', () => ({ rasterizeSvg: async () => new Uint8ClampedArray(4) }))

it('bakes the same artwork and settings once, and different settings separately', async () => {
  const { reliefMaps } = await import('../src/pipeline')
  const gold = resolveOptions({ svg: '<svg/>' })
  const deep = resolveOptions({ svg: '<svg/>', relief: { depth: 0.1 } })
  const a = reliefMaps('<svg/>', gold.bake, gold.bakeKey, 256)
  const b = reliefMaps('<svg/>', gold.bake, gold.bakeKey, 256)
  expect(b.key).toBe(a.key)
  expect(await b.bake()).toBe(await a.bake())
  expect(bakeAsync).toHaveBeenCalledOnce()
  const c = reliefMaps('<svg/>', deep.bake, deep.bakeKey, 256)
  expect(c.key).not.toBe(a.key)
  await c.bake()
  expect(bakeAsync).toHaveBeenCalledTimes(2)
})
