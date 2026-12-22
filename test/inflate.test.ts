import { describe, expect, it } from 'vitest'
import { bake, profileKinds } from '../src/bake/bake'
import { inflate } from '../src/bake/inflate'
import { embossedBadge } from './fixtures/bake-cases'

const size = 128
/** An anti-aliased horizontal bar centred in the map. */
function bar(halfWidth: number): Float32Array {
  const mask = new Float32Array(size * size)
  for (let y = 0; y < size; y++) mask.fill(Math.max(0, Math.min(1, halfWidth + 0.5 - Math.abs(y + 0.5 - size / 2))), y * size, (y + 1) * size)
  return mask
}
const centre = (map: Float32Array, y = size / 2) => map[y * size + size / 2]

describe('inflate', () => {
  it('matches the exact membrane across a bar', () => {
    const radius = 12
    const u = inflate(bar(20), size, radius)
    for (const y of [48, 54, 60, 64]) {
      const exact = 1 - Math.cosh((y + 0.5 - size / 2) / radius) / Math.cosh(20.5 / radius)
      expect(centre(u, y)).toBeCloseTo(exact, 1)
    }
    expect(centre(u, 40)).toBe(0)
  })

  it('has no crease along the middle and keeps narrow shapes lower', () => {
    const u = inflate(bar(10), size, 12)
    const slope = (y: number) => centre(u, y + 1) - centre(u, y)
    expect(Math.abs(slope(62) - slope(64))).toBeLessThan(0.02)
    expect(centre(u)).toBeLessThan(centre(inflate(bar(30), size, 12)))
  })

  it('raises finite, symmetric pillow relief', () => {
    const input = embossedBadge(size)
    input.params = { ...input.params, rim: 0, profile: profileKinds.pillow, bevel: 0.08, smoothing: 1 }
    const { surface } = bake(input)
    expect(surface.every(Number.isFinite)).toBe(true)
    const row = (size / 2) * size
    for (const x of [30, 40, 50]) expect(surface[(row + x) * 4]).toBeCloseTo(surface[(row + size - 1 - x) * 4], 2)
    expect(surface[(row + size / 2) * 4]).toBeGreaterThan(surface[(row + 30) * 4])
  })
})
