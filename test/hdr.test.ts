import { describe, expect, it } from 'vitest'
import { decodeHdr } from '../src/render/hdr'

function hdr(width: number, height: number, pixels: number[], newline = '\n'): ArrayBuffer {
  const header = new TextEncoder().encode(['#?RADIANCE', 'FORMAT=32-bit_rle_rgbe', '', `-Y ${height} +X ${width}`, ''].join(newline))
  return new Uint8Array([...header, ...pixels]).buffer
}
describe('HDR decoding', () => {
  it('decodes flat RGBE with LF and CRLF headers', () => {
    for (const nl of ['\n', '\r\n']) {
      const out = decodeHdr(hdr(1, 1, [128, 64, 32, 129], nl))
      expect([...out.data]).toEqual([1, .5, .25, 1])
    }
  })
  it('decodes RLE channels', () => {
    const out = decodeHdr(hdr(8, 1, [2, 2, 0, 8, 136, 128, 136, 64, 136, 32, 136, 129]))
    expect([...out.data.slice(0, 4)]).toEqual([1, .5, .25, 1])
    expect([...out.data.slice(-4)]).toEqual([1, .5, .25, 1])
  })
  it.each([
    [1, 1, []], [8, 1, [2, 2, 0, 8]], [8, 1, [2, 2, 0, 8, 0]],
    [8, 1, [2, 2, 0, 8, 137, 128]], [8, 1, [2, 2, 0, 7]],
    [8, 1, [2, 2, 0, 8, 8, 1]], [0, 1, []], [999999, 999999, []],
  ] as [number, number, number[]][])('rejects malformed dimensions/pixels (%s × %s, %j)', (w,h,px) => {
    expect(() => decodeHdr(hdr(w,h,px))).toThrow(/HDR/)
  })
  it('rejects truncated headers', () => {
    expect(() => decodeHdr(new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe').buffer)).toThrow(/truncated/)
  })
})
