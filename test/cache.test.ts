import { afterEach, describe, expect, it, vi } from 'vitest'
import { PromiseLru, SharedCache } from '../src/cache'

afterEach(() => vi.useRealTimers())

describe('SharedCache', () => {
  it('creates a value once for every holder and disposes it after the last release', async () => {
    vi.useFakeTimers()
    const dispose = vi.fn()
    const cache = new SharedCache<object>(4000, dispose)
    const create = vi.fn(async () => ({}))
    const first = await cache.acquire('art', create)
    const second = await cache.acquire('art', create)
    expect(create).toHaveBeenCalledOnce()
    expect(second.value).toBe(first.value)
    cache.release(first)
    await vi.advanceTimersByTimeAsync(4000)
    expect(dispose).not.toHaveBeenCalled()
    cache.release(second)
    await vi.advanceTimersByTimeAsync(3999)
    expect(dispose).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(dispose).toHaveBeenCalledExactlyOnceWith(first.value)
  })

  it('reuses a released value acquired again within the keep-alive time', async () => {
    vi.useFakeTimers()
    const dispose = vi.fn()
    const cache = new SharedCache<object>(4000, dispose)
    const create = vi.fn(async () => ({}))
    cache.release(await cache.acquire('art', create))
    await vi.advanceTimersByTimeAsync(2000)
    const again = await cache.acquire('art', create)
    await vi.advanceTimersByTimeAsync(4000)
    expect(create).toHaveBeenCalledOnce()
    expect(dispose).not.toHaveBeenCalled()
    cache.release(again)
  })

  it('creates fresh values after clear without disposing them when old leases are released', async () => {
    vi.useFakeTimers()
    const dispose = vi.fn()
    const cache = new SharedCache<object>(4000, dispose)
    const stale = await cache.acquire('art', async () => ({ stale: true }))
    cache.clear()
    const fresh = await cache.acquire('art', async () => ({ fresh: true }))
    expect(fresh.value).not.toBe(stale.value)
    cache.release(stale)
    await vi.advanceTimersByTimeAsync(4000)
    expect(dispose).toHaveBeenCalledExactlyOnceWith(stale.value)
    expect((await cache.acquire('art', async () => ({}))).value).toBe(fresh.value)
  })

  it('retries after a failed creation', async () => {
    const cache = new SharedCache<string>(4000, () => {})
    await expect(cache.acquire('art', async () => { throw new Error('bake failed') })).rejects.toThrow('bake failed')
    await expect(cache.acquire('art', async () => 'ok')).resolves.toMatchObject({ value: 'ok' })
  })
})

describe('PromiseLru', () => {
  it('shares one pending result per key and forgets failures', async () => {
    const lru = new PromiseLru<string>({ entries: 4 })
    const produce = vi.fn(async () => 'svg')
    await Promise.all([lru.get('a', produce), lru.get('a', produce)])
    expect(produce).toHaveBeenCalledOnce()
    await expect(lru.get('b', async () => { throw new Error('404') })).rejects.toThrow('404')
    await expect(lru.get('b', async () => 'retried')).resolves.toBe('retried')
  })

  it('evicts the least recently used entry beyond the entry limit', async () => {
    const lru = new PromiseLru<string>({ entries: 2 })
    await lru.get('a', async () => 'a')
    await lru.get('b', async () => 'b')
    await lru.get('a', async () => 'a2')
    await lru.get('c', async () => 'c')
    expect(await lru.get('a', async () => 'a3')).toBe('a')
    expect(await lru.get('b', async () => 'b2')).toBe('b2')
  })

  it('evicts by size but keeps the newest entry even when it alone is over budget', async () => {
    const lru = new PromiseLru<number>({ entries: 8, bytes: 10, sizeOf: (n) => n })
    await lru.get('small', async () => 4)
    await lru.get('huge', async () => 50)
    expect(await lru.get('huge', async () => -1)).toBe(50)
    expect(await lru.get('small', async () => -1)).toBe(-1)
  })
})
