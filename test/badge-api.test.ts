import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Badgecraft } from '../src/badge'
import { schedule } from '../src/scheduler'
import type { BadgeOptions } from '../src/types'

vi.mock('../src/render/renderer', () => ({ Renderer: { shared: () => null } }))
vi.mock('../src/pipeline', () => ({}))
vi.mock('../src/svg/load', () => ({ loadSvgSource: async (source: string) => source }))
vi.mock('../src/svg/prepare', () => ({
  parseSvg: () => ({ hasAttribute: () => false, setAttribute: () => {} }),
}))
vi.mock('../src/scheduler', () => ({ schedule: vi.fn(), unschedule: vi.fn() }))

let resize: (entries: unknown[]) => void
let draw: ReturnType<typeof vi.fn>
let encodeBlob: ReturnType<typeof vi.fn>
let decodeImage: ReturnType<typeof vi.fn>
let pointer: Record<string, (event: unknown) => void>
const badges: Badgecraft[] = []

function createBadge(options: Partial<BadgeOptions> = {}): Badgecraft {
  const host = {
    style: {},
    getClientRects: () => [],
    appendChild: () => {},
    hasAttribute: () => false,
    setAttribute: () => {},
  } as unknown as HTMLElement
  const badge = new Badgecraft(host, { svg: '<svg/>', onError: () => {}, ...options })
  badges.push(badge)
  return badge
}

function resizeCanvas(width: number, height = width): void {
  resize([{ contentRect: { width, height } }])
}

beforeEach(() => {
  draw = vi.fn()
  pointer = {}
  encodeBlob = vi.fn((callback: BlobCallback) => callback(new Blob(['image'])))
  decodeImage = vi.fn(async () => {})
  const context = { clearRect: vi.fn(), drawImage: draw }
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  vi.stubGlobal('document', {
    createElement: () => ({
      style: {}, width: 0, height: 0,
      setAttribute: () => {},
      addEventListener: (type: string, listener: (event: unknown) => void) => { pointer[type] = listener },
      removeEventListener: () => {}, remove: () => {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      getContext: () => context,
      toDataURL: () => 'data:image/png;base64,test',
      toBlob: encodeBlob,
    }),
  })
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: typeof resize) { resize = callback }
    observe() {}
    disconnect() {}
  })
  vi.stubGlobal('IntersectionObserver', undefined)
  vi.stubGlobal('XMLSerializer', class { serializeToString() { return '<svg/>' } })
  vi.stubGlobal('Image', class {
    src = ''
    naturalWidth = 20
    naturalHeight = 10
    decode = decodeImage
  })
})

afterEach(() => {
  for (const badge of badges.splice(0)) badge.destroy()
  vi.unstubAllGlobals()
})

describe('flat fallback lifecycle and exports', () => {
  it.each(['float', 'shine'] as const)('redraws once for an update without continuing idle %s', async (idle) => {
    const badge = createBadge({ idle, quality: 64 })
    resizeCanvas(100)
    await badge.ready
    draw.mockClear()
    vi.mocked(schedule).mockClear()
    badge.update({ padding: 0.3 })
    expect(schedule).toHaveBeenCalledWith(badge)
    expect(badge.frame(1 / 60)).toBe(false)
    expect(draw).toHaveBeenCalledOnce()
    expect(draw.mock.calls[0].slice(1)).toEqual([30, 40, 40, 20])
  })

  it.each(['spin', 'glint'] as const)('does not request another frame for %s', async (motion) => {
    const badge = createBadge()
    resizeCanvas(100)
    await badge.ready
    badge[motion]()
    expect(badge.frame(1 / 60)).toBe(false)
  })

  it('waits for a positive canvas before reporting its initial draw', async () => {
    const badge = createBadge()
    const ready = vi.fn()
    badge.ready.then(ready)
    // An explicit quality update can start decoding before layout is available.
    badge.update({ quality: 64 })
    await vi.waitFor(() => expect(decodeImage).toHaveBeenCalledOnce())
    await Promise.resolve()
    await Promise.resolve()
    expect(draw).not.toHaveBeenCalled()
    expect(ready).not.toHaveBeenCalled()
    resizeCanvas(100)
    await badge.ready
    expect(draw).toHaveBeenCalled()
    expect(ready).toHaveBeenCalledOnce()
  })

  it('exports current padding synchronously before the next scheduled frame', async () => {
    const badge = createBadge()
    resizeCanvas(100)
    await badge.ready
    expect(draw.mock.calls.at(-1)?.slice(1)).toEqual([6, 28, 88, 44])
    badge.update({ padding: 0.3 })
    expect(badge.toDataURL()).toContain('data:image/png')
    expect(draw.mock.calls.at(-1)?.slice(1)).toEqual([30, 40, 40, 20])
    badge.update({ padding: 0.2 })
    await badge.toBlob()
    expect(draw.mock.calls.at(-1)?.slice(1)).toEqual([20, 35, 60, 30])
  })

  it('rejects toBlob when canvas encoding throws instead of throwing synchronously', async () => {
    const badge = createBadge()
    const error = new DOMException('Canvas is tainted', 'SecurityError')
    encodeBlob.mockImplementation(() => { throw error })
    let result: Promise<Blob | null> | undefined
    expect(() => { result = badge.toBlob() }).not.toThrow()
    await expect(result).rejects.toBe(error)
  })

  it('rejects toBlob when its synchronous redraw fails before encoding', async () => {
    const badge = createBadge()
    resizeCanvas(100)
    await badge.ready
    const error = new Error('Canvas redraw failed')
    draw.mockImplementation(() => { throw error })
    let result: Promise<Blob | null> | undefined
    expect(() => { result = badge.toBlob() }).not.toThrow()
    await expect(result).rejects.toBe(error)
    expect(encodeBlob).not.toHaveBeenCalled()
  })

  it('does not redraw the removed canvas when exported after destruction', async () => {
    const badge = createBadge()
    resizeCanvas(100)
    await badge.ready
    badge.destroy()
    draw.mockClear()
    badge.toDataURL()
    expect(draw).not.toHaveBeenCalled()
  })
})

describe('pointer redraws', () => {
  function redrawRequests(): number {
    vi.mocked(schedule).mockClear()
    for (let x = 0; x < 3; x++) pointer.pointermove({ clientX: x, clientY: 0, pointerId: 1, pointerType: 'mouse' })
    pointer.pointerleave({})
    return vi.mocked(schedule).mock.calls.length
  }

  it.each(['tilt', 'drag', 'none'] as const)('asks for none on a locked %s badge', (interaction) => {
    createBadge({ interaction, locked: true })
    expect(redrawRequests()).toBe(0)
  })

  it('follows the pointer again once unlocked', () => {
    const badge = createBadge({ locked: true })
    badge.update({ locked: false })
    expect(redrawRequests()).toBe(4)
  })

  it.each(['drag', 'none'] as const)('still redraws an unlocked %s badge on leave', (interaction) => {
    createBadge({ interaction })
    expect(redrawRequests()).toBe(1)
  })
})
