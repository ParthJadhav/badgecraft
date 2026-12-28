import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Badgecraft } from '../src/badge'
import { Renderer } from '../src/render/renderer'
import { schedule } from '../src/scheduler'
import type { BadgeOptions } from '../src/types'

vi.mock('../src/render/renderer', () => ({ Renderer: { shared: vi.fn(() => null) } }))
vi.mock('../src/pipeline', () => ({ reliefMaps: () => ({ key: 'maps' }) }))
vi.mock('../src/svg/load', () => ({ loadSvgSource: async (source: string) => source }))
vi.mock('../src/svg/prepare', () => ({
  parseSvg: () => ({ hasAttribute: () => false, setAttribute: () => {}, querySelector: () => null }),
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

describe('canvas sizing', () => {
  it.each(['vertical-rl', 'vertical-lr', 'sideways-rl', 'sideways-lr'])(
    'maps native device pixels to physical axes in %s', async (writingMode) => {
      const badge = createBadge()
      const style = { writingMode }
      vi.stubGlobal('getComputedStyle', () => style)
      const entry = {
        devicePixelContentBoxSize: [{ inlineSize: 121, blockSize: 241 }],
        contentRect: { width: 240, height: 120 },
      }
      resize([entry])
      await badge.ready
      expect(badge.canvas).toMatchObject({ width: 241, height: 121 })

      style.writingMode = 'horizontal-tb'
      resize([{ ...entry, contentRect: { width: 120, height: 240 } }])
      expect(badge.canvas).toMatchObject({ width: 121, height: 241 })
    },
  )

  it('keeps contentRect physical when scaling by DPR in vertical writing', async () => {
    const badge = createBadge()
    vi.stubGlobal('getComputedStyle', () => ({ writingMode: 'vertical-rl' }))
    vi.stubGlobal('window', { devicePixelRatio: 1.5 })
    resizeCanvas(161, 81)
    await badge.ready
    expect(badge.canvas).toMatchObject({ width: 242, height: 122 })
  })

  describe('axis swaps between frames', () => {
    type Layout = { writingMode: string; width: number; height: number }
    const vertical: Layout = { writingMode: 'vertical-rl', width: 240, height: 120 }
    const horizontal: Layout = { writingMode: 'horizontal-tb', width: 120, height: 240 }
    let host: Layout
    let frames: (() => void)[]
    let layout: () => void
    let nativePixels: boolean

    beforeEach(() => {
      frames = []
      nativePixels = true
      vi.stubGlobal('getComputedStyle', () => ({ writingMode: host.writingMode }))
      vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback))
      // Like the browser, report only targets whose logical size differs from their last report.
      vi.stubGlobal('ResizeObserver', class {
        targets = new Map<{ style: CSSStyleDeclaration }, string>()
        constructor(callback: typeof resize) {
          layout = () => {
            const entries = []
            for (const [target, last] of this.targets) {
              const fixed = /width:(\d+)px;height:(\d+)px/.exec(target.style.cssText)
              const width = fixed ? Number(fixed[1]) : host.width
              const height = fixed ? Number(fixed[2]) : host.height
              const [inlineSize, blockSize] = host.writingMode === 'horizontal-tb' ? [width, height] : [height, width]
              if (last === `${inlineSize}x${blockSize}`) continue
              this.targets.set(target, `${inlineSize}x${blockSize}`)
              const box = [{ inlineSize, blockSize }]
              entries.push({
                target, contentRect: { width, height }, contentBoxSize: box,
                devicePixelContentBoxSize: nativePixels ? box : undefined,
              })
            }
            if (entries.length) callback(entries)
          }
        }
        observe(target: { style: CSSStyleDeclaration }) { this.targets.set(target, '') }
        disconnect() { this.targets.clear() }
      })
    })

    const runFrame = (beforeLayout = () => {}) => {
      for (const callback of frames.splice(0)) callback()
      beforeLayout()
      layout()
    }

    it.each([
      [vertical, horizontal, true], [horizontal, vertical, true],
      [vertical, horizontal, false], [horizontal, vertical, false],
    ])('measures a swap from $writingMode that keeps both logical sizes', async (from, to, native) => {
      nativePixels = native
      host = from
      const badge = createBadge()
      layout()
      expect(badge.canvas).toMatchObject({ width: from.width, height: from.height })
      runFrame(() => { host = to })
      expect(badge.canvas).toMatchObject({ width: to.width, height: to.height })
    })

    it('measures a swap made right after a resize in the same frame', async () => {
      host = { writingMode: 'horizontal-tb', width: 240, height: 120 }
      const badge = createBadge()
      layout()
      host = { writingMode: 'vertical-rl', width: 200, height: 100 }
      layout()
      expect(badge.canvas).toMatchObject({ width: 200, height: 100 })
      host = { writingMode: 'horizontal-tb', width: 100, height: 200 }
      runFrame()
      runFrame()
      expect(badge.canvas).toMatchObject({ width: 100, height: 200 })
    })

    it.each([[vertical, horizontal], [horizontal, vertical]])(
      'measures a swap from $writingMode made by onReady during a resize', async (from, to) => {
        host = { ...from, width: 0, height: 0 }
        const badge = createBadge({ onReady: () => { host = to } })
        // Finish the artwork first, so the first real size draws at once.
        badge.update({ quality: 64 })
        await new Promise((resolve) => setTimeout(resolve))
        host = from
        layout()
        expect(host).toBe(to)
        runFrame()
        runFrame()
        expect(badge.canvas).toMatchObject({ width: to.width, height: to.height })
      },
    )

    it.each([vertical, horizontal])(
      'reports a failed load once in $writingMode and retries at a new size', async (from) => {
        host = from
        decodeImage.mockRejectedValueOnce(new Error('broken artwork'))
        const onError = vi.fn()
        createBadge({ onError }).ready.catch(() => {})
        layout()
        await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
        for (let i = 0; i < 3; i++) {
          runFrame()
          await new Promise((resolve) => setTimeout(resolve))
        }
        expect(decodeImage).toHaveBeenCalledOnce()
        expect(onError).toHaveBeenCalledOnce()

        host = { ...from, width: 300 }
        runFrame()
        await vi.waitFor(() => expect(draw).toHaveBeenCalled())
        expect(onError).toHaveBeenCalledOnce()
      },
    )
  })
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

  it('skips hidden locked edits without losing a pending padding change', async () => {
    const badge = createBadge({ locked: true })
    resizeCanvas(100)
    await badge.ready
    draw.mockClear()
    badge.update({ exposure: 2, pose: { yaw: 40 } })
    badge.frame(1 / 60)
    expect(draw).not.toHaveBeenCalled()
    badge.update({ padding: 0.2 })
    badge.update({ shadow: 0 })
    badge.frame(1 / 60)
    expect(draw).toHaveBeenCalledOnce()
    expect(draw.mock.calls[0].slice(1)).toEqual([20, 35, 60, 30])
  })

  it('repaints the decoded inline artwork for relief edits without repeating readiness', async () => {
    const onReady = vi.fn()
    const badge = createBadge({ onReady })
    resizeCanvas(100)
    await badge.ready
    const image = draw.mock.calls[0][0]
    badge.update({ relief: { depth: 0.08 } })
    await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(2))
    expect(draw.mock.calls[1][0]).toBe(image)
    expect(decodeImage).toHaveBeenCalledOnce()
    expect(onReady).toHaveBeenCalledOnce()
  })

  it.each([{ color: 'red' }, { svg: '<svg><path/></svg>' }])('retries a failed replacement on a relief edit after %o', async change => {
    const onError = vi.fn()
    const badge = createBadge({ onError })
    resizeCanvas(100)
    await badge.ready
    const image = draw.mock.calls[0][0]
    decodeImage.mockRejectedValueOnce(new Error('decode failed'))
    badge.update(change)
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
    badge.toDataURL()
    expect(draw.mock.calls[1][0]).toBe(image)
    badge.update({ relief: { depth: 0.08 } })
    await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(3))
    expect(draw.mock.calls[2][0]).not.toBe(image)
    expect(decodeImage).toHaveBeenCalledTimes(3)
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
    badge.toDataURL()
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

describe('reduced motion', () => {
  beforeEach(() => {
    vi.mocked(Renderer.shared).mockImplementation(() => ({
      onRestore: () => () => {}, acquireEnvironment: async () => ({ key: 'env', value: {} }),
      releaseEnvironment: () => {},
    } as unknown as Renderer))
  })
  afterEach(() => vi.mocked(Renderer.shared).mockReturnValue(null))
  it('shares one live query across badges and reads the current preference on each check', () => {
    let reduced = false
    class LiveQuery {
      get matches() { return reduced }
    }
    const matchMedia = vi.fn(() => new LiveQuery())
    vi.stubGlobal('window', { MediaQueryList: LiveQuery, matchMedia })
    const idle = createBadge({ idle: 'shine' })
    const badge = createBadge()
    vi.mocked(schedule).mockClear()

    expect(idle.frame(1 / 60)).toBe(true)
    reduced = true
    expect(idle.frame(1 / 60)).toBe(false)
    badge.spin()
    badge.glint()
    expect(schedule).not.toHaveBeenCalled()
    reduced = false
    badge.glint()
    expect(schedule).toHaveBeenCalledOnce()
    expect(matchMedia).toHaveBeenCalledExactlyOnceWith('(prefers-reduced-motion: reduce)')
  })

  it('follows a replacement matcher even when it returns snapshots', () => {
    class LiveQuery { get matches() { return true } }
    const view = { MediaQueryList: LiveQuery, matchMedia: () => new LiveQuery() }
    vi.stubGlobal('window', view)
    const badge = createBadge({ idle: 'shine' })
    expect(badge.frame(1 / 60)).toBe(false)
    let reduced = false
    view.matchMedia = () => ({ matches: reduced })
    expect(badge.frame(1 / 60)).toBe(true)
    reduced = true
    expect(badge.frame(1 / 60)).toBe(false)
  })

  it('does not cache a shim that stores matches on each instance', () => {
    let reduced = false
    class Snapshot { matches = reduced }
    vi.stubGlobal('window', { MediaQueryList: Snapshot, matchMedia: () => new Snapshot() })
    const badge = createBadge({ idle: 'shine' })
    expect(badge.frame(1 / 60)).toBe(true)
    reduced = true
    expect(badge.frame(1 / 60)).toBe(false)
  })

  it('resumes floating after a spin unless reduced motion was enabled mid-spin', () => {
    let reduced = false
    vi.stubGlobal('window', { matchMedia: () => ({ matches: reduced }) })

    function runSpin(idle: 'none' | 'float', limit: number, reduceDuringSpin = false) {
      const badge = createBadge({ idle })
      badge.spin()
      for (let frame = 1; frame <= limit; frame++) {
        if (reduceDuringSpin && frame === 2) reduced = true
        if (!badge.frame(1 / 60)) return frame
      }
      return null
    }

    const settled = runSpin('none', 600)
    expect.assert(settled !== null && settled > 2)
    expect(runSpin('float', settled + 10)).toBeNull()
    expect(runSpin('float', settled + 10, true)).toBe(settled)
  })

  it('returns to the hovered tilt after a spin unless the pointer left mid-spin', async () => {
    const drawBadge = vi.fn()
    vi.mocked(Renderer.shared).mockReturnValueOnce({
      onRestore: () => () => {}, draw: drawBadge, releaseEnvironment: () => {}, releaseBadgeTextures: () => {},
      acquireEnvironment: async () => ({ key: 'env', value: {} }),
      acquireBadgeTextures: async (key: string) => ({ key, value: { heightScale: 1 } }),
    } as unknown as Renderer)
    const badge = createBadge()
    resizeCanvas(100)
    await vi.waitFor(() => {
      badge.frame(1 / 60)
      expect(drawBadge).toHaveBeenCalled()
    })

    function settle() {
      for (let frame = 0; frame < 1000; frame++) {
        if (badge.frame(1 / 60)) continue
        const { pitch, yaw } = drawBadge.mock.lastCall![0]
        return { pitch, yaw }
      }
      throw new Error('The badge never came to rest')
    }

    const forward = settle()
    pointer.pointermove({ clientX: 95, clientY: 10, pointerId: 1, pointerType: 'mouse' })
    const hovered = settle()
    expect(hovered.pitch).toBeLessThan(forward.pitch - 0.1)
    expect(hovered.yaw).toBeGreaterThan(forward.yaw + 0.1)

    badge.spin()
    const returned = settle()
    expect(returned.pitch).toBeCloseTo(hovered.pitch, 6)
    expect(returned.yaw).toBeCloseTo(hovered.yaw, 6)

    badge.spin()
    for (let frame = 0; frame < 10; frame++) expect(badge.frame(1 / 60)).toBe(true)
    pointer.pointerleave({})
    const left = settle()
    expect(left.pitch).toBeCloseTo(forward.pitch, 6)
    expect(left.yaw).toBeCloseTo(forward.yaw, 6)
  })

  it('allows motion without matchMedia or a window', () => {
    const badge = createBadge({ idle: 'shine' })
    expect(badge.frame(1 / 60)).toBe(true)
    vi.stubGlobal('window', undefined)
    expect(badge.frame(1 / 60)).toBe(true)
  })
})

describe('environment updates', () => {
  function trackEnvironments() {
    const acquireEnvironment = vi.fn(async ({ key }: { key: string }) => ({ key }))
    const releaseEnvironment = vi.fn()
    vi.mocked(Renderer.shared).mockReturnValueOnce({
      onRestore: () => () => {}, acquireEnvironment, releaseEnvironment,
    } as unknown as Renderer)
    const badge = createBadge()
    const keys = () => acquireEnvironment.mock.calls.map(([env]) => env.key)
    return { badge, keys, releaseEnvironment }
  }

  it('starts only the last synchronous change, including before readiness', async () => {
    const { badge, keys, releaseEnvironment } = trackEnvironments()
    expect(keys()).toEqual(['preset:studio'])
    const url = 'https://example.com/room.hdr'
    badge.update({ environment: 'night' })
    badge.update({ environment: { url, intensity: 1 } })
    badge.setOptions({ svg: '<svg/>', environment: { url, intensity: 2 } })
    badge.update({ exposure: 1.5 })
    await Promise.resolve()
    expect(keys()).toEqual(['preset:studio', `url:${url}|2`])
    expect(releaseEnvironment).toHaveBeenCalledWith({ key: 'preset:studio' })

    badge.update({ environment: 'soft' })
    badge.destroy()
    await Promise.resolve()
    expect(keys()).toHaveLength(2)
    expect(releaseEnvironment).toHaveBeenCalledWith({ key: `url:${url}|2` })
  })

  it.each(['room.hdr', 'blob:https://example.com/room'])('starts %s before its base or lifetime can change', async url => {
    const { badge, keys } = trackEnvironments()
    badge.update({ environment: 'night' })
    badge.update({ environment: url })
    expect(keys()).toEqual(['preset:studio', `url:${url}|1`])
    await Promise.resolve()
    expect(keys()).toHaveLength(2)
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
