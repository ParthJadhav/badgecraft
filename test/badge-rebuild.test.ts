import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Badgecraft } from '../src/badge'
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
  reliefMaps: (source: string, settings: { params: { depth: number } }, size: number) => ({ key: `${source}:${settings.params.depth}:${size}` }),
}))
vi.mock('../src/svg/load', () => ({ loadSvgSource: async (source: string) => source }))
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
  gpu.release = (lease) => { leased.splice(leased.indexOf((lease as Lease).key), 1) }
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

describe('changes while maps are baking', () => {
  it('starts the first change at once and skips every change that was overtaken before its turn', async () => {
    await start()
    await change(0.02)
    expect(keys()).toEqual(['a:0.02:256'])
    for (let i = 3; i <= 30; i++) await change(i / 100)
    expect(keys()).toEqual(['a:0.02:256', 'a:0.03:256'])
    await bakes[0].finish()
    expect(keys()).toEqual(['a:0.02:256', 'a:0.03:256', 'a:0.3:256'])
    await bakes[1].finish()
    await bakes[2].finish()
    expect(gpu.drawn).toEqual(['a:0.02:256', 'a:0.03:256', 'a:0.3:256'])
    expect(leased).toEqual(['a:0.3:256'])
  })

  it('never goes back to maps older than the ones shown', async () => {
    await start()
    await change(0.02)
    await change(0.03)
    await change(0.04)
    await bakes[1].finish()
    await bakes[0].finish()
    expect(gpu.drawn).toEqual(['a:0.03:256'])
    await bakes[2].finish()
    expect(gpu.drawn).toEqual(['a:0.03:256', 'a:0.04:256'])
    expect(leased).toEqual(['a:0.04:256'])
  })

  it('keeps the current maps when the change is undone before its bake finishes', async () => {
    await start()
    await change(0.02)
    await change(0.01)
    await bakes[0].finish()
    expect(gpu.drawn).toEqual([])
    expect(leased).toEqual(['a:0.01:256'])
  })

  it('never shows earlier artwork after the svg changed', async () => {
    await start()
    await change(0.02)
    await change(0.03)
    await change(0.03, 'b')
    await bakes[0].finish()
    await bakes[1].finish()
    expect(gpu.drawn).toEqual([])
    await bakes[2].finish()
    expect(gpu.drawn).toEqual(['b:0.03:256'])
  })

  it('waits for the newest options before the badge is ready', async () => {
    await change(0.02)
    await change(0.03)
    await bakes[0].finish()
    await bakes[1].finish()
    expect(gpu.drawn).toEqual([])
    expect(onReady).not.toHaveBeenCalled()
    await bakes[2].finish()
    expect(gpu.drawn).toEqual(['a:0.03:256'])
    expect(onReady).toHaveBeenCalledOnce()
  })

  it('reports only the newest failure, and still bakes the newest change after an overtaken one fails', async () => {
    await start()
    await change(0.02)
    await change(0.03)
    await change(0.04)
    await bakes[0].fail('overtaken')
    expect(onError).not.toHaveBeenCalled()
    await bakes[2].fail('newest')
    expect(onError.mock.calls).toEqual([[new Error('newest')]])
    await bakes[1].finish()
    expect(gpu.drawn).toEqual([])
    await change(0.05)
    await bakes[3].finish()
    expect(gpu.drawn).toEqual(['a:0.05:256'])
  })

  it('starts nothing after destroy and releases maps that arrive late', async () => {
    await start()
    await change(0.02)
    await change(0.03)
    await change(0.04)
    badge.destroy()
    await bakes[0].finish()
    await bakes[1].finish()
    expect(bakes).toHaveLength(2)
    expect(gpu.drawn).toEqual([])
    expect(leased).toEqual([])
  })

  it('bakes a waiting change at the size the badge has by then', async () => {
    await start()
    await change(0.02)
    await change(0.03)
    await change(0.04)
    resize(640)
    await flush()
    expect(bakes).toHaveLength(2)
    await bakes[0].finish()
    expect(keys()[2]).toBe('a:0.04:704')
    await bakes[2].finish()
    expect(gpu.drawn.at(-1)).toBe('a:0.04:704')
  })

  it('rebuilds after a restored context even when the bakes in flight are older', async () => {
    await start()
    await change(0.02)
    await change(0.03)
    gpu.restore()
    await flush()
    await bakes[0].finish()
    expect(keys()[2]).toBe('a:0.03:256')
    await bakes[2].finish()
    expect(gpu.drawn.at(-1)).toBe('a:0.03:256')
  })
})
