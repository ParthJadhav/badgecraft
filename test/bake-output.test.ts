import { deepStrictEqual } from 'node:assert'
import { createHash } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { bake, profileKinds, type BakeOutput } from '../src/bake/bake'
import workerCode from '../src/bake/worker-code.generated'
import { ringBadge } from './fixtures/bake-input'
import { embossedBadge, sparseBadge } from './fixtures/bake-cases'
import { referenceFastBlur, referenceGaussianBlur } from './fixtures/blur-reference'
import { fastBlur, gaussianBlur } from '../src/bake/filters'

function hash(out: BakeOutput) {
  return createHash('sha256').update(new Uint8Array(out.surface.buffer))
    .update(out.albedo).update(out.weights)
    .update(JSON.stringify([out.size, out.heightScale, out.coverage])).digest('hex')
}

describe('bake output compatibility', () => {
  it('changes only heightScale across the pillow depth range', () => {
    const atDepth = (depth: number) => {
      const input = ringBadge(128)
      input.params.profile = profileKinds.pillow
      input.params.depth = depth
      const out = bake(input)
      expect(out.heightScale).toBe(depth)
      return hash({ ...out, heightScale: 1 })
    }
    expect(atDepth(0.001)).toBe(atDepth(0.5))
  })

  it('preserves blur bytes for narrow, rectangular, clamped, and signed fields', () => {
    let seed = 23
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296)
    for (const [width, height] of [[1, 1], [1, 31], [37, 1], [13, 19], [32, 47]]) {
      for (const sigma of [0, 0.01, 0.2, 0.9, 1.5, 2, 2.1, 5, 19, 64]) {
        const fields = [
          Float32Array.from({ length: width * height }, () => random() * 20 - 10),
          new Float32Array(width * height).fill(0.5),
          Float32Array.from({ length: width * height }, (_, i) => i === 0 ? 1 : 0),
        ]
        for (const field of fields) {
          const input = field.slice()
          const actual = fastBlur(field, width, height, sigma)
          const expected = referenceFastBlur(field, width, height, sigma)
          deepStrictEqual(new Uint8Array(actual.buffer), new Uint8Array(expected.buffer))
          deepStrictEqual(field, input)
        }
      }
    }
  })

  it('preserves Gaussian bytes and per-tap rounding on narrow and rectangular images', () => {
    for (const [width, height] of [[1, 1], [1, 31], [37, 1], [13, 19], [32, 47]]) {
      const field = Float32Array.from({ length: width * height }, (_, i) => Math.sin(i * 1.7) * 20 - 10)
      const original = field.slice()
      for (const sigma of [0, 0.01, 0.2, 0.9, 1.5, 2.1, 5]) {
        const actual = gaussianBlur(field, width, height, sigma)
        const expected = referenceGaussianBlur(field, width, height, sigma)
        deepStrictEqual(new Uint8Array(actual.buffer), new Uint8Array(expected.buffer))
        deepStrictEqual(field, original)
        expect(actual).not.toBe(field)
      }
    }
  })

  it.each([0, 1, 2, 3])('leaves its input untouched, profile %s', (profile) => {
    for (const badge of [ringBadge, embossedBadge]) {
      const input = badge(96)
      Object.assign(input.params, { profile, rim: 0.05 })
      const before = structuredClone(input)
      bake(input)
      expect(input).toEqual(before)
    }
  })

  // Captured from the complete source snapshot before the median/blur changes.
  // Freeze surface floats, albedo/occlusion, weights, height, and coverage.
  it.each([
    [256, 0, '84c00b1ef362aad387f4074cf17c7ee56805f986fd6b18545419398c40c865aa'],
    [256, 2, 'd039baeaa450267dc8615dfce244d6a3feb78706ca02ea0889a3b135ed3544d7'],
    [512, 0, 'ecb3e7b3c33273c3df4ab9ffec883fffb726e4a851033545652446918c2bd511'],
    [512, 2, '77c15c2a498c1f858ee06e3cb717959dd6535209ae4671149809b09dc895cd5b'],
  ] as const)('preserves baseline bytes at %s px, profile %s', (size, profile, expected) => {
    const input = ringBadge(size)
    input.params.profile = profile
    expect(hash(bake(input))).toBe(expected)
  })

  // Measured against the immutable post-first-pass source snapshot. The empty
  // inset channel exercises embossed fast paths; sparse pools include fractional
  // coverage, multiple seed colours, open holes, and disconnected silhouettes.
  it.each([
    ['embossed', 0, '224babde0d630f71e5eff6dc32726ab68f29efa92f317a0bb3e0aff8468e5a10'],
    ['embossed', 2, 'a3f7fbb44e9f343f32b95330d665d9de41970641bd60285d92c41f1716f96149'],
    ['sparse', 0, '75439411a933fc2da384887cf4053cc0477d0d74ec9c958571ccb5687e980c60'],
    ['sparse', 2, '8af5a71e9326d14afba0aa85b0ec3de0349ab3fb2531072758a345e330cfab56'],
  ] as const)('preserves %s baseline bytes for profile %s', (fixture, profile, expected) => {
    const input = fixture === 'embossed' ? embossedBadge(256) : sparseBadge(256)
    input.params.profile = profile
    expect(hash(bake(input))).toBe(expected)
  })

  it('ships the same bake in the generated worker bundle', () => {
    for (const fixture of [ringBadge, embossedBadge, sparseBadge]) {
      const input = fixture(128)
      const expected = bake(input)
      let response: { id: number; out?: BakeOutput; error?: string } | undefined
      const scope = {
        onmessage: (_event: { data: { id: number; input: typeof input } }) => {},
        postMessage: (message: typeof response) => { response = message },
      }
      runInNewContext(workerCode, { self: scope })
      scope.onmessage({ data: { id: 7, input } })
      expect(response?.id).toBe(7)
      expect(response?.error).toBeUndefined()
      expect(expected.hasInset).toBe(fixture !== embossedBadge)
      expect(response?.out?.hasInset).toBe(expected.hasInset)
      expect(hash(response!.out!)).toBe(hash(expected))
    }
  })
})
