import { describe, expect, it } from 'vitest'
import { upperMedian } from '../src/bake/median'

describe('ridge median', () => {
  it('matches the sorted upper median for plateaus, monotonic ridges, and uneven widths', () => {
    let seed = 7
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296)
    for (const size of [1, 2, 9, 32, 257, 4096, 20000]) {
      for (const values of [
        Array(size).fill(3),
        Array.from({ length: size }, (_, i) => i),
        Array.from({ length: size }, (_, i) => size - i),
        Array.from({ length: size }, () => Math.floor(random() * 7)),
        Array.from({ length: size }, () => random() * 100),
      ]) {
        const expected = [...values].sort((a, b) => a - b)[size >> 1]
        expect(upperMedian(values)).toBe(expected)
      }
    }
  })
})
