import { afterEach, expect, it, vi } from 'vitest'
import type { BakeOutput } from '../src/bake/bake'
import type { Renderer, BadgeTextures } from '../src/render/renderer'

afterEach(() => { vi.useRealTimers(); vi.resetModules() })

function renderer() {
  return {
    generation: 0,
    createBadgeTextures: vi.fn(() => ({} as BadgeTextures)),
    deleteBadgeTextures: vi.fn(),
  } as unknown as Renderer
}

const output = { surface: new Float32Array(4), albedo: new Uint8Array(4), weights: new Uint8Array(4) } as BakeOutput

it('shares the bake but keeps GPU textures local to each renderer', async () => {
  vi.useFakeTimers()
  const { acquireMaps, releaseMaps } = await import('../src/pipeline')
  const a = renderer(), b = renderer()
  const produce = vi.fn(async () => output)
  const first = await acquireMaps(a, 'same-svg', produce)
  const reused = await acquireMaps(a, 'same-svg', produce)
  const other = await acquireMaps(b, 'same-svg', produce)
  expect(produce).toHaveBeenCalledOnce()
  expect(a.createBadgeTextures).toHaveBeenCalledOnce()
  expect(b.createBadgeTextures).toHaveBeenCalledOnce()
  expect(reused.textures).toBe(first.textures)
  expect(other.textures).not.toBe(first.textures)
  releaseMaps(a, first)
  releaseMaps(a, reused)
  releaseMaps(b, other)
  await vi.advanceTimersByTimeAsync(4000)
  expect(a.deleteBadgeTextures).toHaveBeenCalledWith(first.textures)
  expect(b.deleteBadgeTextures).toHaveBeenCalledWith(other.textures)
})

it('uploads fresh textures after restoration without deleting the replacement', async () => {
  vi.useFakeTimers()
  const { acquireMaps, releaseMaps } = await import('../src/pipeline')
  const a = renderer()
  const produce = vi.fn(async () => output)
  const stale = await acquireMaps(a, 'restored-svg', produce)
  a.generation++
  const fresh = await acquireMaps(a, 'restored-svg', produce)
  expect(produce).toHaveBeenCalledOnce()
  expect(fresh.textures).not.toBe(stale.textures)
  releaseMaps(a, stale)
  await vi.advanceTimersByTimeAsync(4000)
  expect(a.deleteBadgeTextures).not.toHaveBeenCalled()
  const reused = await acquireMaps(a, 'restored-svg', produce)
  expect(reused.textures).toBe(fresh.textures)
  releaseMaps(a, fresh)
  releaseMaps(a, reused)
  await vi.advanceTimersByTimeAsync(4000)
  expect(a.deleteBadgeTextures).toHaveBeenCalledOnce()
})
