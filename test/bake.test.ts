import { describe, expect, it } from 'vitest'
import { bake, type BakeInput, fillHoles, profileCurve } from '../src/bake/bake'
import { edt2d, edt2dNearest, INF, insideDistance, signedDistance } from '../src/bake/edt'
import { embossedBadge } from './fixtures/bake-cases'
import { params, ringBadge } from './fixtures/bake-input'
import { fastBlur, gaussianBlur } from '../src/bake/filters'

function randomSeeds(w: number, h: number, density: number, seed = 1): Float32Array {
  let s = seed
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const g = new Float32Array(w * h)
  for (let i = 0; i < g.length; i++) g[i] = rand() < density ? 0 : INF
  return g
}

describe('edt', () => {
  it('matches brute force squared distances', () => {
    const w = 37
    const h = 23
    const seeds = randomSeeds(w, h, 0.03, 7)
    const grid = seeds.slice()
    edt2d(grid, w, h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let best = Infinity
        for (let j = 0; j < w * h; j++) {
          if (seeds[j] !== 0) continue
          const dx = (j % w) - x
          const dy = Math.floor(j / w) - y
          best = Math.min(best, dx * dx + dy * dy)
        }
        expect(grid[y * w + x]).toBeCloseTo(best, 3)
      }
    }
  })

  it('reports a nearest seed at the reported distance', () => {
    const w = 31
    const h = 29
    const seeds = randomSeeds(w, h, 0.05, 3)
    const grid = seeds.slice()
    const nearest = edt2dNearest(grid, w, h)
    for (let i = 0; i < w * h; i++) {
      const j = nearest[i]
      expect(seeds[j]).toBe(0)
      const dx = (j % w) - (i % w)
      const dy = Math.floor(j / w) - Math.floor(i / w)
      expect(dx * dx + dy * dy).toBeCloseTo(grid[i], 3)
    }
  })

  it('computes signed distances of a disc to sub-pixel accuracy', () => {
    const size = 64
    const r = 20
    const cov = new Float32Array(size * size)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // 4x4 supersampled coverage
        let c = 0
        for (let sy = 0; sy < 4; sy++)
          for (let sx = 0; sx < 4; sx++) {
            const px = x + (sx + 0.5) / 4 - 32
            const py = y + (sy + 0.5) / 4 - 32
            if (px * px + py * py < r * r) c++
          }
        cov[y * size + x] = c / 16
      }
    }
    const sd = signedDistance(cov, size, size)
    let edgeErr = 0
    let farErr = 0
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const truth = r - Math.hypot(x + 0.5 - 32, y + 0.5 - 32)
        if (Math.abs(truth) > 10) continue
        const err = Math.abs(sd[y * size + x] - truth)
        if (Math.abs(truth) < 2) edgeErr = Math.max(edgeErr, err)
        else farErr = Math.max(farErr, err)
      }
    }
    expect(edgeErr).toBeLessThan(0.35)
    expect(farErr).toBeLessThan(0.12)
    const inside = insideDistance(cov, size, size)
    expect(inside[0]).toBe(0)
    expect(inside[32 * size + 32]).toBeGreaterThan(19)
  })
})

describe('filters', () => {
  it('preserves the mean and constants', () => {
    const w = 40
    const h = 30
    const flat = new Float32Array(w * h).fill(0.5)
    for (const v of fastBlur(flat, w, h, 6)) expect(v).toBeCloseTo(0.5, 5)
    for (const v of gaussianBlur(flat, w, h, 1.2)) expect(v).toBeCloseTo(0.5, 5)
  })
})

describe('fillHoles', () => {
  it('fills a ring into a disc but leaves the outside empty', () => {
    const size = 40
    const union = new Float32Array(size * size)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x - 20, y - 20)
        union[y * size + x] = d > 10 && d < 14 ? 1 : 0
      }
    const filled = fillHoles(union, size)
    expect(filled[20 * size + 20]).toBe(1)
    expect(filled[0]).toBe(0)
    expect(filled[20 * size + 38]).toBe(0)
  })
})

describe('profiles', () => {
  it('are monotonic from 0 to 1', () => {
    for (const kind of [0, 1, 2]) {
      let prev = -1
      for (let t = 0; t <= 1.0001; t += 0.05) {
        const v = profileCurve(t, kind)
        expect(v).toBeGreaterThanOrEqual(prev)
        prev = v
      }
      expect(profileCurve(0, kind)).toBe(0)
      expect(profileCurve(1, kind)).toBe(1)
    }
  })
})

describe('bake', () => {
  const size = 96
  const out = bake(ringBadge(size))
  const at = (x: number, y: number) => out.surface[(y * size + x) * 4]

  it('produces maps of the right size', () => {
    expect(out.surface.length).toBe(size * size * 4)
    expect(out.albedo.length).toBe(size * size * 4)
    expect(out.weights.length).toBe(size * size * 4)
    expect(out.coverage).toBeGreaterThan(0.3)
  })

  it('raises the wire above the enamel and peaks on its centre line', () => {
    const c = size / 2
    const wireCentre = Math.round(c + size * 0.32)
    const enamelMid = Math.round(c + size * 0.15)
    expect(at(wireCentre, c)).toBeGreaterThan(0.85)
    expect(at(wireCentre, c)).toBeGreaterThan(at(enamelMid, c) + 0.2)
    expect(at(wireCentre, c)).toBeGreaterThanOrEqual(at(wireCentre - 2, c) - 1e-3)
    expect(at(wireCentre, c)).toBeGreaterThanOrEqual(at(wireCentre + 2, c) - 1e-3)
    expect(at(0, 0)).toBe(0)
  })

  it('has a positive signed distance inside and negative outside', () => {
    const c = size / 2
    expect(out.surface[(c * size + c) * 4 + 3]).toBeGreaterThan(20)
    expect(out.surface[3]).toBeLessThan(-5)
  })

  it('dilates the albedo colour into empty space', () => {
    expect(out.albedo[0]).toBe(220)
    expect(out.albedo[1]).toBe(30)
  })

  it('assigns normalised material weights', () => {
    const c = size / 2
    const i = (c * size + c) * 4
    expect(out.weights[i + 1]).toBe(255)
    const w = Math.round(c + size * 0.32)
    expect(out.weights[(c * size + w) * 4]).toBe(255)
  })

  it('keeps a solid raised surface across rounded stroke/fill seams without sealing a real slit', () => {
    const input = embossedBadge(size)
    input.params = { ...input.params, rim: 0, smoothing: 0, fillHoles: false }
    const centre = size / 2
    const offset = (centre * size + centre) * 4
    // A stroke over an opaque raised fill. The separate role channels lost
    // one level of coverage in compositing, but their union is opaque.
    input.roles.set([127, 255, 0], offset)
    const solid = bake(input)
    expect(solid.surface[offset]).toBe(1)
    expect(solid.surface[offset + 3]).toBeGreaterThan(20)

    // This time with a genuine gap in the combined masks.
    input.roles[offset + 1] = input.slotsB[offset + 2] = 254
    const slit = bake(input)
    expect(slit.surface[offset]).toBeLessThan(0.95)
    expect(slit.surface[offset + 3]).toBeLessThan(1)
  })

  it('adds a metal rim along the silhouette', () => {
    const rimmed = bake({ ...ringBadge(size), params })
    const c = size / 2
    const edge = Math.round(c + size * 0.335)
    expect(rimmed.weights[(c * size + edge) * 4]).toBeGreaterThan(200)
  })
})

describe('albedo colours', () => {
  const size = 32
  const middle = size / 2
  const blue = [20, 40, 230]
  const red = [230, 30, 20]

  /** Bakes a square painted column by column, as enamel or wire, with an empty 4px margin. */
  function bakeColumns(paint: (x: number) => { rgba: number[]; wire?: boolean }) {
    const n = size * size
    const input: BakeInput = {
      size,
      roles: new Uint8Array(n * 4),
      slotsA: new Uint8Array(n * 4),
      slotsB: new Uint8Array(n * 4),
      albedo: new Uint8Array(n * 4),
      params: { ...params, rim: 0, fillHoles: false },
    }
    for (let y = 4; y < size - 4; y++) {
      for (let x = 4; x < size - 4; x++) {
        const at = (y * size + x) * 4
        const { rgba, wire } = paint(x)
        input.roles.set(wire ? [255, 255, 0] : [0, 255, 255], at)
        input.slotsB.set(wire ? [255, 0, 255] : [0, 255, 0], at)
        input.albedo.set(rgba, at)
      }
    }
    const { albedo } = bake(input)
    return (x: number, y: number) => [...albedo.subarray((y * size + x) * 4, (y * size + x) * 4 + 3)]
  }

  it('keeps the colour of a translucent region beside an opaque one', () => {
    const color = bakeColumns((x) => ({ rgba: x < middle ? [...blue, 255] : [...red, 102] }))
    for (let x = 4; x < size - 4; x++) expect(color(x, middle)).toEqual(x < middle ? blue : red)
    // Each side of the empty margin continues the colour next to it.
    expect(color(0, middle)).toEqual(blue)
    expect(color(0, 0)).toEqual(blue)
    expect(color(size - 1, middle)).toEqual(red)
    expect(color(size - 1, size - 1)).toEqual(red)
  })

  it('fills an antialiased edge under a wire from the nearest fill', () => {
    const fringe = [90, 200, 60]
    const color = bakeColumns((x) => {
      if (x < middle) return { rgba: [...blue, 255] }
      return { rgba: x === middle ? [...fringe, 100] : [0, 0, 0, 0], wire: true }
    })
    for (let x = 0; x < size; x++) expect(color(x, middle)).toEqual(blue)
  })

  it('leaves empty space white when every region is translucent', () => {
    const color = bakeColumns((x) => ({ rgba: x < middle ? [...blue, 102] : [...red, 102] }))
    expect(color(middle - 1, middle)).toEqual(blue)
    expect(color(middle, middle)).toEqual(red)
    expect(color(0, 0)).toEqual([255, 255, 255])
  })
})
