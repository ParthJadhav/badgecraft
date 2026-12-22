import type { BakeParams } from '../../src/bake/bake'

export const params: BakeParams = {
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
export function ringBadge(size: number) {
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
        roles[i * 4] = roles[i * 4 + 1] = 255
        slotsB[i * 4] = slotsB[i * 4 + 2] = 255
      } else if (fill) {
        roles[i * 4 + 2] = roles[i * 4 + 1] = 255
        slotsB[i * 4 + 1] = 255
        albedo.set([220, 30, 90, 255], i * 4)
      }
    }
  return { size, roles, slotsA, slotsB, albedo, params: { ...params, rim: 0 } }
}
