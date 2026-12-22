import type { BakeInput } from '../../src/bake/bake'
import { params, ringBadge } from './bake-input'

/** The same filled medal as the legacy fixture, embossed rather than inset. */
export function embossedBadge(size: number): BakeInput {
  const input = ringBadge(size)
  for (let i = 0; i < size * size; i++) {
    const at = i * 4
    input.roles[at] = input.roles[at + 2] = 0
    input.slotsB[at] = input.slotsB[at + 2] = Math.max(input.slotsB[at], input.slotsB[at + 1])
    input.slotsB[at + 1] = 0
  }
  input.params = { ...params }
  return input
}

/** Disjoint anti-aliased enamel pools and wires, with holes left open. */
export function sparseBadge(size: number): BakeInput {
  const n = size * size
  const roles = new Uint8Array(n * 4)
  const slotsA = new Uint8Array(n * 4)
  const slotsB = new Uint8Array(n * 4)
  const albedo = new Uint8Array(n * 4)
  const shapes = [[0.3, 0.3], [0.7, 0.3], [0.5, 0.68]]
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (y * size + x) * 4
      for (let shape = 0; shape < shapes.length; shape++) {
        const [cx, cy] = shapes[shape]
        const distance = Math.hypot(x + 0.5 - size * cx, y + 0.5 - size * cy)
        const outer = Math.max(0, Math.min(1, size * 0.12 + 0.5 - distance))
        const inner = Math.max(0, Math.min(1, size * 0.085 + 0.5 - distance))
        if (outer <= 0) continue
        roles[at] = slotsB[at] = slotsB[at + 2] = Math.round((outer - inner) * 255)
        roles[at + 2] = slotsB[at + 1] = Math.round(inner * 255)
        roles[at + 1] = Math.round(outer * 255)
        albedo[at] = shape === 0 ? 235 : 40
        albedo[at + 1] = shape === 1 ? 220 : 45
        albedo[at + 2] = shape === 2 ? 230 : 65
        albedo[at + 3] = Math.round(inner * 255)
      }
    }
  }
  return { size, roles, slotsA, slotsB, albedo, params: { ...params, rim: 0, fillHoles: false } }
}
