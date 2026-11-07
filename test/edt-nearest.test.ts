import { describe, expect, it } from 'vitest'
import { edt2dNearest, INF } from '../src/bake/edt'

describe('nearest distance transform', () => {
  it.each([[1, 31], [37, 1], [37, 23], [128, 129], [161, 128], [512, 513]])(
    'preserves exact distances and column-first tie ordering for %s × %s images', (width, height) => {
      const input = new Float32Array(width * height).fill(INF)
      let random = 23
      const seeds: { index: number; x: number; y: number; value: number }[] = []
      // Ascending x, then y, reproduces the two original 1D transforms' tie
      // priority. Include nonzero squared seed offsets and rectangular tiles.
      for (let x = 0; x < width; x++) {
        for (let y = 0; y < height; y++) {
          random = Math.imul(random, 1664525) + 1013904223 >>> 0
          if ((x === 0 && y === 0) || random / 4294967296 < Math.min(0.006, 40 / input.length)) {
            const value = (random % 3) * 0.125
            const index = y * width + x
            input[index] = value
            seeds.push({ index, x, y, value })
          }
        }
      }
      const expectedDistance = new Float32Array(input.length)
      const expectedNearest = new Int32Array(input.length)
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let best = Infinity
          for (const seed of seeds) {
            const dx = x - seed.x
            const dy = y - seed.y
            const distance = seed.value + dx * dx + dy * dy
            if (distance < best) {
              best = distance
              expectedNearest[y * width + x] = seed.index
            }
          }
          expectedDistance[y * width + x] = best
        }
      }
      const grid = input.slice()
      const nearest = edt2dNearest(grid, width, height)
      expect(grid).toEqual(expectedDistance)
      expect(nearest).toEqual(expectedNearest)
    },
    // The brute-force reference is O(pixels × seeds) and exceeds the 5 s default on a loaded machine.
    60_000,
  )
})
