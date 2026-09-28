import { describe, expect, it } from 'vitest'
import { bake, fillHoles, profileCurve, type BakeParams } from '../src/bake/bake'
import { edt2d, edt2dNearest, INF, insideDistance, signedDistance } from '../src/bake/edt'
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

const params: BakeParams = {
  depth: 0.05,
  rim: 0.03,
  fillHoles: true,
  floor: 0.3,
  profile: 0,
  bevel: 0.02,
  edge: 0.014,
  enamelLevel: 0.16,
  enamelDome: 0.12,
  domeWidth: 0.05,
  smoothing: 0.9,
}

/** A stroked ring (wire) around a filled disc (enamel), like a simple medal. */
function ringBadge(size: number) {
  const n = size * size
  const roles = new Uint8Array(n * 4)
  const slotsA = new Uint8Array(n * 4)
  const slotsB = new Uint8Array(n * 4)
  const albedo = new Uint8Array(n * 4)
  const c = size / 2
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c)
      const wire = d > size * 0.3 && d < size * 0.34
      const fill = d <= size * 0.3
      if (wire) {
        roles[i * 4] = 255
        slotsB[i * 4] = 255
      } else if (fill) {
        roles[i * 4 + 2] = 255
        slotsB[i * 4 + 1] = 255
        albedo.set([220, 30, 90, 255], i * 4)
      }
    }
  return { size, roles, slotsA, slotsB, albedo, params: { ...params, rim: 0 } }
}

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

  it('adds a metal rim along the silhouette', () => {
    const rimmed = bake({ ...ringBadge(size), params })
    const c = size / 2
    const edge = Math.round(c + size * 0.335)
    expect(rimmed.weights[(c * size + edge) * 4]).toBeGreaterThan(200)
  })
})
