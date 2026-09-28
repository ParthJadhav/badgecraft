import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { reliefMesh } from '../src/render/mesh'

function field(size: number, distance: (x: number, y: number) => number) {
  const surface = new Float32Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    surface[(y * size + x) * 4 + 3] = distance((x + 0.5) / size, (y + 0.5) / size) * size
  }
  return surface
}

// Count geometric edges, identifying the separate front/back/wall vertices by
// position. A closed solid must use every edge exactly twice in opposite directions.
function verifyClosed(surface: Float32Array, size: number) {
  const mesh = reliefMesh(surface, size)
  const { vertices: v, indices, faceCount } = mesh
  const edges = new Map<string, number[]>()
  const key = (i: number, side: number) => `${v[i * 3].toFixed(7)},${v[i * 3 + 1].toFixed(7)},${v[i * 3 + 2] || side}`
  const triangle = (ids: number[], side: number) => {
    const points = ids.map(i => key(i, side))
    expect(new Set(points).size).toBe(3)
    for (let j = 0; j < 3; j++) {
      const a = points[j], b = points[(j + 1) % 3]
      const k = [a, b].sort().join('|')
      const counts = edges.get(k) ?? []
      counts.push(a < b ? 1 : -1)
      edges.set(k, counts)
    }
  }
  for (let i = 0; i < faceCount; i += 3) {
    const ids = Array.from(indices.slice(i, i + 3))
    triangle(ids, 1)
    triangle(ids.reverse(), -1)
  }
  for (let i = faceCount; i < indices.length; i += 3) triangle(Array.from(indices.slice(i, i + 3)), 0)
  for (const counts of edges.values()) {
    expect(counts.length).toBe(2)
    expect(counts[0] + counts[1]).toBe(0)
  }
  return mesh
}

describe('relief mesh', () => {
  it('closes front and back along a curved silhouette', () => {
    const mesh = verifyClosed(field(32, (x, y) => 0.4 - Math.hypot(x - 0.5, y - 0.5)), 32)
    expect(mesh.indices.length).toBeGreaterThan(mesh.faceCount)
  })
  it('preserves holes and disconnected islands', () => {
    verifyClosed(field(32, (x, y) => {
      const r = Math.hypot(x - 0.5, y - 0.5)
      return Math.max(Math.min(0.42 - r, r - 0.25), 0.1 - r)
    }), 32)
  })
  it('handles a contour exactly on grid vertices without degenerate triangles', () => {
    verifyClosed(field(32, (x, y) => 0.25 - Math.max(Math.abs(x - 0.5), Math.abs(y - 0.5))), 32)
  })
  it('closes artwork that reaches the map boundary', () => {
    verifyClosed(field(16, () => 1), 16)
  })
  it('emits no triangles for empty artwork', () => {
    expect(reliefMesh(field(16, () => -1), 16).indices.length).toBe(0)
  })
})

// Captured from the pre-optimization clipping implementation. These freeze the
// complete vertex/index bytes and face/wall split, not just an image similarity.
// A fast path must preserve winding, zero-distance welding, holes, and map walls.
describe('mesh output compatibility', () => {
  const cases: [string, number, (x: number, y: number) => number, string][] = [
    ['circle', 64, (x, y) => 0.4 - Math.hypot(x - 0.5, y - 0.5), 'e0e7ee7b0db5610bf2425bdb7a4123ed4c489188a99145a637da52e4fe07fe98'],
    ['holes', 64, (x, y) => {
      const r = Math.hypot(x - 0.5, y - 0.5)
      return Math.max(Math.min(0.42 - r, r - 0.25), 0.1 - r)
    }, 'bb39ffb83ee23f2e163dab870799a077258e51dc74298817bae23af55c316853'],
    ['grid contour', 64, (x, y) => 0.25 - Math.max(Math.abs(x - 0.5), Math.abs(y - 0.5)), '9067601310765ce97dc6dbf469b262d0f3e46e4dec6982172b5df139fa77f4f2'],
    ['map boundary', 64, () => 1, '9dd1dece03e32ded3c67432956f422bd1f94cbc2a2e384616c6f69cd29501542'],
    ['empty', 64, () => -1, '2a079909b87e080030ddd0303fb7640d9b6b5243bd9c6890b1758f9baf7de7be'],
    ['dense circle', 384, (x, y) => 0.4 - Math.hypot(x - 0.5, y - 0.5), '2b7af229aa74ff97b33a52942ce63611de0e5970d5991dd0acc0141c6e2bb64e'],
  ]
  it.each(cases)('preserves every output byte: %s', (_name, size, distance, expected) => {
    const mesh = reliefMesh(field(size, distance), size)
    const digest = createHash('sha256')
      .update(new Uint8Array(mesh.vertices.buffer))
      .update(new Uint8Array(mesh.indices.buffer))
      .update(String(mesh.faceCount))
      .digest('hex')
    expect(digest).toBe(expected)
  })
})
