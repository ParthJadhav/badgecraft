import { afterEach, describe, expect, it, vi } from 'vitest'

const chrome = vi.hoisted(() => ({ launch: vi.fn() }))
vi.mock('playwright-core', () => ({ chromium: chrome }))
vi.mock('node:fs/promises', () => ({ readFile: async () => '' }))

// The Node entry is shipped as JavaScript with its public declaration alongside
// it; importing by URL keeps this test independent of declaration resolution.
const { renderBadge } = await import(new URL('../cli/render.mjs', import.meta.url).href)

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('Node image export', () => {
  it('returns the encoded image in the requested format, blocks the network and always disposes the badge and Chrome', async () => {
    const destroy = vi.fn()
    const encode = vi.fn(() => 'data:image/webp;base64,ZXhwb3J0')
    const badgeCanvas = {
      width: 64, height: 64,
      getContext: () => ({ getImageData: () => ({ data: new Uint8Array([0, 0, 0, 255]) }) }),
    }
    vi.stubGlobal('window', {
      BadgecraftLibrary: {
        isSupported: () => true,
        Badgecraft: class {
          canvas = badgeCanvas
          ready = Promise.resolve()
          destroy = destroy
        },
      },
    })
    vi.stubGlobal('document', {
      getElementById: () => ({}),
      createElement: () => ({
        getContext: () => ({ drawImage: () => {} }),
        toDataURL: encode,
      }),
    })
    const close = vi.fn()
    const route = vi.fn()
    chrome.launch.mockResolvedValue({
      close,
      newContext: async () => ({
        route,
        newPage: async () => ({
          setDefaultTimeout: () => {}, setContent: async () => {}, addScriptTag: async () => {},
          evaluate: async (fn: (args: unknown) => unknown, args: unknown) => fn(args),
        }),
      }),
    })

    const image = await renderBadge('<svg/>', { size: 64, format: 'webp', imageQuality: 0.8 })
    expect(image).toEqual(Buffer.from('export'))
    expect(encode).toHaveBeenCalledExactlyOnceWith('image/webp', 0.8)
    expect(route).toHaveBeenCalledOnce()
    expect(destroy).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  })

  it('rejects invalid options without launching Chrome', async () => {
    for (const options of [{ size: 0 }, { imageQuality: NaN }, { environment: 'https://example.com/light.hdr' }]) {
      await expect(renderBadge('<svg/>', options)).rejects.toBeInstanceOf(Error)
    }
    expect(chrome.launch).not.toHaveBeenCalled()
  })
})
