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
    draw: (px: number, times = 1, h = px, frame?: number) => {
      for (let i = 0; i < times; i++) sizer.fit(canvas, px, h, frame)
    },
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

  it('forgets an old shrink after a long run at the smaller size', () => {
    const { size, draw } = setup()
    draw(2048)
    draw(220, 8)
    draw(2048)
    draw(220, 8)
    expect(size.width).toBe(2048) // An immediate regrowth still backs off.
    draw(220, 300)
    draw(2048)
    draw(220, 8)
    expect(size).toEqual({ width: 256, height: 256 })
  })

  it('keeps both axes for alternating wide and tall draws, then releases only the unused axis', () => {
    const { size, resizes, draw } = setup()
    for (let i = 0; i < 100; i++) { draw(1900, 1, 215); draw(116, 1, 1850) }
    expect(size).toEqual({ width: 1920, height: 1920 })
    expect(resizes()).toBe(2)
    draw(116, 8, 1850)
    expect(size).toEqual({ width: 256, height: 1920 })
    expect(resizes()).toBe(3)
  })

  it('avoids shrinking between large draws in consecutive frames regardless of batch size or order', () => {
    const { size, resizes, draw } = setup()
    for (let frame = 1; frame <= 30; frame++) {
      const before = [0, 150, 300][frame % 3]
      draw(220, before, 220, frame)
      draw(2048, 1, 2048, frame)
      draw(220, 300 - before, 220, frame)
    }
    expect(resizes()).toBe(2)
    draw(220, 20, 220, 31)
    draw(220, 20, 220, 32)
    expect(size).toEqual({ width: 256, height: 256 })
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
