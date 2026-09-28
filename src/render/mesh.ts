/** Clip the relief grid to the distance-field contour so edge triangles never
 * collapse across empty texels. Shared intersections keep adjacent cells welded. */
export function reliefMesh(surface: Float32Array, size: number): {
  vertices: Float32Array
  indices: Uint32Array
  faceCount: number
} {
  const steps = Math.min(size, 384)
  const vertices: number[] = []
  const indices: number[] = []
  const distances: number[] = []
  const edges = new Map<string, number>()
  const boundary: [number, number][] = []
  const sample = (u: number, v: number) => {
    const x = Math.max(0, Math.min(size - 1, u * size - 0.5))
    const y = Math.max(0, Math.min(size - 1, v * size - 0.5))
    const ix = Math.floor(x), iy = Math.floor(y)
    const jx = Math.min(ix + 1, size - 1), jy = Math.min(iy + 1, size - 1)
    const a = surface[(iy * size + ix) * 4 + 3] * (1 - x + ix) + surface[(iy * size + jx) * 4 + 3] * (x - ix)
    const b = surface[(jy * size + ix) * 4 + 3] * (1 - x + ix) + surface[(jy * size + jx) * 4 + 3] * (x - ix)
    return a * (1 - y + iy) + b * (y - iy)
  }
  for (let y = 0; y <= steps; y++) for (let x = 0; x <= steps; x++) {
    vertices.push(x / steps, y / steps, 0)
    distances.push(sample(x / steps, y / steps))
  }
  const crossing = (a: number, b: number) => {
    if (distances[a] === 0) return a
    if (distances[b] === 0) return b
    const key = a < b ? `${a}:${b}` : `${b}:${a}`
    const found = edges.get(key)
    if (found !== undefined) return found
    // Refine against the bilinear field, rather than interpolating a long
    // diagonal through the curved silhouette.
    let lo = 0, hi = 1
    for (let i = 0; i < 12; i++) {
      const t = (lo + hi) / 2
      const d = sample(vertices[a * 3] * (1 - t) + vertices[b * 3] * t, vertices[a * 3 + 1] * (1 - t) + vertices[b * 3 + 1] * t)
      if ((d >= 0) === (distances[a] >= 0)) lo = t
      else hi = t
    }
    const t = (lo + hi) / 2
    const id = vertices.length / 3
    vertices.push(vertices[a * 3] * (1 - t) + vertices[b * 3] * t, vertices[a * 3 + 1] * (1 - t) + vertices[b * 3 + 1] * t, 0)
    distances.push(0)
    edges.set(key, id)
    return id
  }
  const triangle = (a: number, b: number, c: number) => {
    const input = [a, b, c], poly: number[] = []
    for (let i = 0; i < 3; i++) {
      const p = input[i], q = input[(i + 1) % 3]
      if (distances[p] >= 0) poly.push(p)
      if ((distances[p] >= 0) !== (distances[q] >= 0)) poly.push(crossing(p, q))
    }
    for (let i = poly.length - 1; i >= 0; i--) {
      if (poly[i] === poly[(i + 1) % poly.length]) poly.splice(i, 1)
    }
    if (poly.length < 3) return
    for (let i = 1; i + 1 < poly.length; i++) indices.push(poly[0], poly[i], poly[i + 1])
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length]
      const onMapEdge = [0, 1].some(axis =>
        vertices[p * 3 + axis] === vertices[q * 3 + axis] &&
        (vertices[p * 3 + axis] === 0 || vertices[p * 3 + axis] === 1))
      if ((distances[p] === 0 && distances[q] === 0) || onMapEdge) boundary.push([p, q])
    }
  }
  for (let y = 0; y < steps; y++) for (let x = 0; x < steps; x++) {
    const a = y * (steps + 1) + x, b = a + 1, c = a + steps + 1, d = c + 1
    // Most cells are wholly inside or outside the silhouette. Avoid allocating
    // and clipping two polygons per cell when no contour can cross either one.
    // Keep map-border cells on the clipping path so their side walls are emitted,
    // and keep zero-distance vertices there for exact contour welding.
    const da = distances[a], db = distances[b], dc = distances[c], dd = distances[d]
    if (da < 0 && db < 0 && dc < 0 && dd < 0) continue
    if (da > 0 && db > 0 && dc > 0 && dd > 0 && x > 0 && y > 0 && x < steps - 1 && y < steps - 1) {
      indices.push(a, c, b, b, c, d)
      continue
    }
    triangle(a, c, b)
    triangle(b, c, d)
  }
  const faceCount = indices.length
  for (const [a, b] of boundary) {
    const i = vertices.length / 3
    // +1 is the front lip, -1 the back lip; 0 uses the face pass.
    for (const [id, side] of [[a, 1], [a, -1], [b, 1], [b, -1]]) vertices.push(vertices[id * 3], vertices[id * 3 + 1], side)
    indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices), faceCount }
}
