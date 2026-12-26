import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Badgecraft } from '../src/badge'
import { loadSvgSource } from '../src/svg/load'
import type { BadgeOptions } from '../src/types'

interface Lease { key: string; value: object }
interface Bake { key: string; finish: () => Promise<void>; fail: (message: string) => Promise<void> }

const gpu = vi.hoisted(() => ({
  drawn: [] as unknown[],
  acquire: (_key: string): Promise<unknown> => Promise.reject(new Error('unset')),
  release: (_lease: unknown): void => {},
  restore: () => {},
}))
vi.mock('../src/render/renderer', () => {
  const renderer = {
    contextLost: false,
    onRestore: (fn: () => void) => { gpu.restore = fn; return () => {} },
    acquireBadgeTextures: (key: string) => gpu.acquire(key),
    releaseBadgeTextures: (lease: unknown) => gpu.release(lease),
    acquireEnvironment: async () => ({ key: 'env', value: {} }),
    releaseEnvironment: () => {},
    draw: ({ maps }: { maps: { key: string } }) => gpu.drawn.push(maps.key),
  }
  return { Renderer: { shared: () => renderer } }
})
vi.mock('../src/pipeline', () => ({
  reliefMaps: (source: string, settings: { params: { depth: number } }, size: number) => ({ matchesInstalled: () => false, key: `${source}:${settings.params.depth}:${size}` }),
}))
vi.mock('../src/svg/load', () => ({ loadSvgSource: vi.fn(async (source: string) => source) }))
vi.mock('../src/scheduler', () => ({ schedule: (badge: Badgecraft) => badge.frame(1 / 60), unschedule: () => {} }))

let bakes: Bake[]
let leased: string[]
let badge: Badgecraft
let onReady: ReturnType<typeof vi.fn>
let onError: ReturnType<typeof vi.fn>
let resize: (px: number) => void
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
const keys = () => bakes.map((bake) => bake.key)
const options = (depth: number, svg = 'a'): BadgeOptions => ({
  svg, relief: { depth }, onReady: onReady as () => void, onError: onError as (error: Error) => void,
})
const change = async (depth: number, svg?: string) => { badge.setOptions(options(depth, svg)); await flush() }

beforeEach(async () => {
  bakes = []
  leased = []
  gpu.drawn = []
  gpu.acquire = (key) => new Promise<Lease>((resolve, reject) => bakes.push({
    key,
    finish: async () => { leased.push(key); resolve({ key, value: { key } }); await flush() },
    fail: async (message) => { reject(new Error(message)); await flush() },
  }))
  gpu.release = (lease) => {
    const index = leased.indexOf((lease as Lease).key)
    expect(index).toBeGreaterThanOrEqual(0)
    leased.splice(index, 1)
  }
  onReady = vi.fn()
  onError = vi.fn()
  const canvas = {
    style: {}, width: 0, height: 0, setAttribute() {}, addEventListener() {}, removeEventListener() {}, remove() {},
    getContext: () => ({}), hasPointerCapture: () => false,
  }
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  vi.stubGlobal('document', { createElement: () => canvas })
  vi.stubGlobal('IntersectionObserver', undefined)
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: (entries: unknown[]) => void) { resize = (px) => callback([{ contentRect: { width: px, height: px } }]) }
    observe() {}
    disconnect() {}
  })
  const host = { style: {}, getClientRects: () => [], appendChild() {}, hasAttribute: () => false, setAttribute() {} }
  badge = new Badgecraft(host as unknown as HTMLElement, options(0.01))
  await flush()
  resize(200)
  await flush()
})

afterEach(() => {
  badge.destroy()
  vi.unstubAllGlobals()
})

/** Finish the first bake, so later changes start from a visible badge. */
async function start() {
  await bakes[0].finish()
  await badge.ready
  bakes = []
  gpu.drawn = []
}

/** Leave eight texture acquisitions unresolved, including the initial bake if still pending. */
async function fillSlots() {
  for (let i = bakes.length; i < 8; i++) await change((i + 2) / 100)
  expect(bakes).toHaveLength(8)
}

describe('changes while maps are baking', () => {
  it('starts overlapping edits immediately and bakes only the latest waiting edit as slots open', async () => {
    await start()
    await fillSlots()
    expect(keys()[0]).toBe('a:0.02:256')
    for (let i = 10; i <= 30; i++) await change(i / 100)
    expect(bakes).toHaveLength(8)
    await Promise.all(bakes.map(bake => bake.finish()))
    expect(bakes).toHaveLength(9)
    expect(keys()[8]).toBe('a:0.3:256')
    expect(gpu.drawn).toEqual([])
    await bakes[8].finish()
    expect(gpu.drawn).toEqual(['a:0.3:256'])
    expect(leased).toEqual(['a:0.3:256'])
  })

  it('never installs superseded maps, even before a later edit fails', async () => {
    await start()
    await change(0.02)
    await change(0.03)
    badge.update({ frame: 'circle', relief: { depth: 0.04 } })
    await flush()
    await bakes[1].finish()
    expect(leased).toEqual(['a:0.01:256'])
    await bakes[2].fail('frame failed')
    await bakes[0].finish()
    expect(onError.mock.calls).toEqual([[new Error('frame failed')]])
    expect(gpu.drawn).toEqual([])
    expect(leased).toEqual(['a:0.01:256'])
  })

  it('keeps the current maps when a queued change is undone', async () => {
    await start()
    await fillSlots()
    await change(0.1)
    await change(0.01)
    await Promise.all(bakes.map(bake => bake.finish()))
    expect(bakes).toHaveLength(8)
    expect(gpu.drawn).toEqual([])
    expect(leased).toEqual(['a:0.01:256'])
  })

  it('never shows earlier artwork after the svg changed', async () => {
    await start()
    await change(0.02)
    await change(0.03)
    await change(0.03, 'b')
    await bakes[0].finish()
    expect(gpu.drawn).toEqual([])
    await bakes[2].finish()
    await bakes[1].finish()
    expect(gpu.drawn).toEqual(['b:0.03:256'])
    expect(leased).toEqual(['b:0.03:256'])
  })

  it('does not restart a queued edit while replacement artwork is loading', async () => {
    await start()
    await fillSlots()
    await change(0.1)
    let rejectLoad!: (error: Error) => void
    vi.mocked(loadSvgSource).mockReturnValueOnce(new Promise((_, reject) => { rejectLoad = reject }))
    await change(0.11, 'missing')
    await bakes[0].finish()
    rejectLoad(new Error('missing artwork'))
    await flush()
    await bakes[1].finish()
    expect(onError.mock.calls).toEqual([[new Error('missing artwork')]])
    expect(bakes).toHaveLength(8)
    expect(leased).toEqual(['a:0.01:256'])
  })

  it('waits for the newest options before the badge is ready', async () => {
    await fillSlots()
    await change(0.1)
    await bakes[0].fail('overtaken')
    expect(onError).not.toHaveBeenCalled()
    await bakes[1].finish()
    expect(gpu.drawn).toEqual([])
    expect(onReady).not.toHaveBeenCalled()
    await bakes[8].finish()
    await badge.ready
    expect(gpu.drawn).toEqual(['a:0.1:256'])
    expect(onReady).toHaveBeenCalledOnce()
  })

  it('rejects initial readiness only for the newest failure', async () => {
    await fillSlots()
    await change(0.1)
    await bakes[0].fail('overtaken')
    await bakes[8].fail('newest')
    await expect(badge.ready).rejects.toThrow('newest')
    await bakes[1].finish()
    expect(onError.mock.calls).toEqual([[new Error('newest')]])
    expect(onReady).not.toHaveBeenCalled()
    expect(leased).toEqual([])
  })

  it('reports a queued failure once and accepts another edit afterwards', async () => {
    await start()
    await fillSlots()
    await change(0.1)
    await bakes[0].fail('overtaken')
    await bakes[8].fail('newest')
    expect(onError.mock.calls).toEqual([[new Error('newest')]])
    await change(0.11)
    await bakes[9].finish()
    await bakes[1].fail('late')
    expect(onError).toHaveBeenCalledOnce()
    expect(gpu.drawn).toEqual(['a:0.11:256'])
  })

  it('drops the queue on destroy and cleans up late successes and failures', async () => {
    await fillSlots()
    await change(0.1)
    badge.destroy()
    await expect(badge.ready).rejects.toMatchObject({ name: 'AbortError' })
    await bakes[0].fail('late')
    await Promise.all(bakes.slice(1).map(bake => bake.finish()))
    expect(bakes).toHaveLength(8)
    expect(onReady).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
    expect(gpu.drawn).toEqual([])
    expect(leased).toEqual([])
  })

  it('bakes a waiting change at the size the badge has by then', async () => {
    await start()
    await fillSlots()
    await change(0.1)
    resize(640)
    await flush()
    expect(bakes).toHaveLength(8)
    await bakes[0].finish()
    expect(keys()[8]).toBe('a:0.1:704')
    await bakes[8].finish()
    expect(gpu.drawn.at(-1)).toBe('a:0.1:704')
  })

  it('rebuilds after a restored context even when the bakes in flight are older', async () => {
    await start()
    await fillSlots()
    await change(0.1)
    gpu.restore()
    await flush()
    await bakes[0].finish()
    expect(keys()[8]).toBe('a:0.1:256')
    await bakes[8].finish()
    expect(gpu.drawn.at(-1)).toBe('a:0.1:256')
  })
})
