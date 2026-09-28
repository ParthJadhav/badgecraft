import { afterEach, expect, it, vi } from 'vitest'
import type { BakeInput } from '../src/bake/bake'

vi.mock('../src/bake/bake', () => ({ bake: vi.fn(() => ({ baked: true })) }))
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })
it('falls back and terminates the pool when postMessage throws', async () => {
  const terminate = vi.fn()
  vi.stubGlobal('navigator', { hardwareConcurrency: 4 })
  vi.stubGlobal('Worker', class {
    terminate = terminate
    postMessage() { throw new Error('transfer failed') }
  })
  const { bakeAsync } = await import('../src/bake/client')
  const input = { roles: new Uint8ClampedArray(4), slotsA: new Uint8ClampedArray(4), slotsB: new Uint8ClampedArray(4), albedo: new Uint8ClampedArray(4) } as BakeInput
  await expect(bakeAsync(input)).resolves.toEqual({ baked: true })
  expect(terminate).toHaveBeenCalledOnce()
  await expect(bakeAsync(input)).resolves.toEqual({ baked: true })
  expect(terminate).toHaveBeenCalledOnce()
})

it('falls back when worker construction is blocked', async () => {
  vi.stubGlobal('navigator', { hardwareConcurrency: 4 })
  vi.stubGlobal('Worker', class { constructor() { throw new Error('CSP blocked worker') } })
  const { bakeAsync } = await import('../src/bake/client')
  await expect(bakeAsync({} as BakeInput)).resolves.toEqual({ baked: true })
})
