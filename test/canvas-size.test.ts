import { describe, expect, it } from 'vitest'
import { CanvasSizer } from '../src/render/canvas-size'

/** A canvas that counts reallocations. */
function setup() {
  const size = { width: 256, height: 256 }
  let resizes = 0
  const canvas = {
    get width() { return size.width },
    set width(value) { size.width = value; resizes++ },
    get height() { return size.height },
    set height(value) { size.height = value; resizes++ },
  }
  const sizer = new CanvasSizer()
  return {
    size,
    resizes: () => resizes,
    draw: (px: number, times = 1, h = px) => { for (let i = 0; i < times; i++) sizer.fit(canvas, px, h) },
  }
}

describe('CanvasSizer', () => {
  it('grows at once and always holds the draw', () => {
    const { size, draw } = setup()
    for (const [w, h] of [[220, 220], [300, 90], [90, 700], [2048, 2048], [1, 1]]) {
      draw(w, 1, h)
      expect(size.width).toBeGreaterThanOrEqual(w)
      expect(size.height).toBeGreaterThanOrEqual(h)
    }
  })

  it('shrinks after a large badge stops drawing', () => {
    const { size, draw } = setup()
    draw(2048)
    draw(220, 7)
    expect(size).toEqual({ width: 2048, height: 2048 })
    draw(220)
    expect(size).toEqual({ width: 256, height: 256 })
  })

  it('keeps room for the largest of the badges still drawing', () => {
    const { size, draw } = setup()
    draw(2048)
    draw(700)
    draw(220, 7)
    expect(size).toEqual({ width: 768, height: 768 })
  })

  it('does not reallocate for one size, or for sizes close to each other', () => {
    const { resizes, draw } = setup()
    draw(1024)
    const before = resizes()
    for (let i = 0; i < 100; i++) { draw(1024); draw(800, 20) }
    expect(resizes()).toBe(before)
  })

  it('stops reallocating when large and small badges animate together', () => {
    const { size, resizes, draw } = setup()
    const frame = () => { draw(2048); draw(220, 20) }
    for (let i = 0; i < 10; i++) frame()
    const settled = resizes()
    for (let i = 0; i < 1000; i++) frame()
    expect(resizes()).toBe(settled)
    expect(size).toEqual({ width: 2048, height: 2048 })
    // It still shrinks once the large badge stops.
    draw(220, 256)
    expect(size).toEqual({ width: 256, height: 256 })
  })
})
