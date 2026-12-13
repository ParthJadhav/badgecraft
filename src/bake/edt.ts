/**
 * Exact Euclidean distance transforms (Felzenszwalb & Huttenlocher, 2012).
 *
 * All grids hold *squared* distances. Seeds are 0 (or a small squared sub-pixel
 * offset for anti-aliased edges), everything else is INF.
 */

export const INF = 1e20

interface Scratch {
  f: Float64Array
  z: Float64Array
  v: Int32Array
}

function scratch(n: number): Scratch {
  return { f: new Float64Array(n), z: new Float64Array(n + 1), v: new Int32Array(n) }
}

/** 1D squared distance transform over a strided line of `grid`, optionally recording the source index. */
function edt1d(
  grid: Float32Array,
  offset: number,
  stride: number,
  length: number,
  s: Scratch,
  arg?: Int32Array,
): void {
  const { f, z, v } = s
  // Only finite sites can win. Sparse outlines leave many whole columns
  // empty, and each non-site would otherwise add a parabola just to pop it.
  let first = 0
  while (first < length && grid[offset + first * stride] >= INF) first++
  if (first === length) {
    if (arg) for (let q = 0; q < length; q++) arg[offset + q * stride] = q
    return
  }
  v[0] = first
  z[0] = -INF
  z[1] = INF
  f[first] = grid[offset + first * stride]
  for (let q = first + 1, k = 0; q < length; q++) {
    const value = grid[offset + q * stride]
    if (value >= INF) continue
    f[q] = value
    const q2 = q * q
    let sq: number
    do {
      const r = v[k]
      sq = (f[q] - f[r] + q2 - r * r) / (q - r) / 2
    } while (sq <= z[k] && --k > -1)
    k++
    v[k] = q
    z[k] = sq
    z[k + 1] = INF
  }
  for (let q = 0, k = 0; q < length; q++) {
    while (z[k + 1] < q) k++
    const r = v[k]
    const qr = q - r
    grid[offset + q * stride] = f[r] + qr * qr
    if (arg) arg[offset + q * stride] = r
  }
}

/** In-place 2D squared EDT. */
export function edt2d(grid: Float32Array, width: number, height: number): void {
  const s = scratch(Math.max(width, height))
  for (let x = 0; x < width; x++) edt1d(grid, x, width, height, s)
  for (let y = 0; y < height; y++) edt1d(grid, y * width, 1, width, s)
}

function transpose(src: Float32Array, dst: Float32Array, width: number, height: number): void {
  for (let by = 0; by < height; by += 32) {
    for (let bx = 0; bx < width; bx += 32) {
      const endY = Math.min(by + 32, height)
      const endX = Math.min(bx + 32, width)
      for (let y = by; y < endY; y++) {
        for (let x = bx; x < endX; x++) dst[x * height + y] = src[y * width + x]
      }
    }
  }
}

/**
 * In-place 2D squared EDT that also returns, for every pixel, the flat index of
 * its nearest seed.
 */
export function edt2dNearest(grid: Float32Array, width: number, height: number): Int32Array {
  const s = scratch(Math.max(width, height))
  const rowOf = new Int32Array(width * height)
  const colOf = new Int32Array(width * height)
  // Large columns otherwise revisit far-apart cache lines for every pixel.
  // Transposition preserves the original column-first transform and its tie
  // ordering while allowing the expensive line transform to walk contiguous
  // storage. Tiles keep both sides of the copy cache-friendly.
  // Measurements show copy overhead outweighs the benefit at 256px.
  const transposed = width >= 512 && height >= 512
  if (transposed) {
    const columns = new Float32Array(width * height)
    transpose(grid, columns, width, height)
    for (let x = 0; x < width; x++) edt1d(columns, x * height, 1, height, s, rowOf)
    transpose(columns, grid, height, width)
  } else {
    for (let x = 0; x < width; x++) edt1d(grid, x, width, height, s, rowOf)
  }
  for (let y = 0; y < height; y++) edt1d(grid, y * width, 1, width, s, colOf)
  // Each column index is consumed once; replace it with the final seed index
  // instead of allocating a third full-size index image.
  const nearest = colOf
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      const sx = colOf[row + x]
      const sy = rowOf[transposed ? sx * height + y : row + sx]
      nearest[row + x] = sy * width + sx
    }
  }
  return nearest
}

/**
 * Offset from a pixel centre to a straight edge along its inward normal, given
 * the pixel's coverage (Gustavson & Strand, "Anti-aliased Euclidean distance transform").
 */
function edgeOffset(nx: number, ny: number, a: number): number {
  let gx = Math.abs(nx)
  let gy = Math.abs(ny)
  if (gx < gy) {
    const t = gx
    gx = gy
    gy = t
  }
  if (gy < 1e-6) return 0.5 - a
  const a1 = (0.5 * gy) / gx
  if (a < a1) return 0.5 * (gx + gy) - Math.sqrt(2 * gx * gy * a)
  if (a < 1 - a1) return (0.5 - a) * gx
  return -0.5 * (gx + gy) + Math.sqrt(2 * gx * gy * (1 - a))
}

/**
 * Signed distance in pixels to the boundary of an anti-aliased coverage mask,
 * positive inside.
 *
 * Every boundary pixel gets a sub-pixel edge point, estimated from its
 * coverage and the coverage gradient. The exact EDT finds the nearest boundary
 * pixel, and the distance is measured to that pixel's edge point. That is far
 * smoother than seeding squared offsets (TinySDF), which leaves ripples that
 * show up in mirror-like reflections.
 */
export interface DistanceOptions {
  /** Only distances inside the mask are needed; outside pixels are left at 0. */
  insideOnly?: boolean
  /** Beyond this many pixels from the edge, skip sub-pixel refinement (error ≤ 0.5px). */
  refineWithin?: number
}

export function signedDistance(
  coverage: Float32Array,
  width: number,
  height: number,
  options: DistanceOptions = {},
): Float32Array {
  const insideOnly = options.insideOnly ?? false
  const refineSq = (options.refineWithin ?? Infinity) ** 2
  const wideSq = Math.min(refineSq, 2304)
  const n = width * height
  const grid = new Float32Array(n)
  // Edge point (ex, ey) and inward normal (nx, ny) for boundary pixels.
  const ex = new Float32Array(n)
  const ey = new Float32Array(n)
  const nx = new Float32Array(n)
  const ny = new Float32Array(n)
  const isSeed = new Uint8Array(n)
  let seeds = 0
  const at = (x: number, y: number) =>
    coverage[(y < 0 ? 0 : y >= height ? height - 1 : y) * width + (x < 0 ? 0 : x >= width ? width - 1 : x)]

  for (let y = 0; y < height; y++) {
    const interiorRow = y > 0 && y < height - 1
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const a = coverage[i]
      // Partial pixels carry the edge; solid pixels only when the edge falls exactly on a pixel border.
      let boundary: boolean
      if (a > 0 && a < 1) boundary = true
      else if (interiorRow && x > 0 && x < width - 1) {
        const l = coverage[i - 1]
        const r = coverage[i + 1]
        const u = coverage[i - width]
        const d = coverage[i + width]
        boundary = a <= 0 ? l >= 1 || r >= 1 || u >= 1 || d >= 1 : l <= 0 || r <= 0 || u <= 0 || d <= 0
      } else {
        boundary =
          a <= 0
            ? Math.max(at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)) >= 1
            : Math.min(at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)) <= 0
      }
      if (!boundary) {
        grid[i] = INF
        continue
      }
      grid[i] = 0
      isSeed[i] = 1
      seeds++
      // Sobel gradient of coverage points inwards.
      const gx =
        at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)
      const gy =
        at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)
      const gl = Math.hypot(gx, gy)
      if (gl > 1e-4) {
        const ux = gx / gl
        const uy = gy / gl
        nx[i] = ux
        ny[i] = uy
        const off = edgeOffset(ux, uy, a)
        ex[i] = x + ux * off
        ey[i] = y + uy * off
      } else {
        ex[i] = x
        ey[i] = y
      }
    }
  }

  const sd = new Float32Array(n)
  if (seeds === 0) {
    const v = coverage[0] >= 0.5 ? width + height : -(width + height)
    sd.fill(v)
    return sd
  }
  const nearest = edt2dNearest(grid, width, height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (insideOnly && coverage[i] <= 0) continue
      const c = nearest[i]
      if (grid[i] > refineSq) {
        const d = Math.sqrt(grid[i])
        sd[i] = coverage[i] >= 0.5 ? d : -d
        continue
      }
      // The nearest seed *centre* is not always the nearest *edge point*: check its neighbours,
      // more widely near edges where profiles are shaped.
      const R = grid[i] < wideSq ? 2 : 1
      const cx = c % width
      const cy = (c - cx) / width
      let s = c
      let best = Infinity
      const minX = Math.max(0, cx - R)
      const maxX = Math.min(width - 1, cx + R)
      const maxY = Math.min(height - 1, cy + R)
      for (let yy = Math.max(0, cy - R); yy <= maxY; yy++) {
        const row = yy * width
        for (let q = row + minX; q <= row + maxX; q++) {
          if (!isSeed[q]) continue
          const qx = x - ex[q]
          const qy = y - ey[q]
          const d2 = qx * qx + qy * qy
          if (d2 < best) {
            best = d2
            s = q
          }
        }
      }
      const dx = x - ex[s]
      const dy = y - ey[s]
      const d = Math.sqrt(best)
      // Near the edge the normal decides the side; further away the pixel's own coverage does.
      const along = dx * nx[s] + dy * ny[s]
      const inside = d < 1.5 && (nx[s] !== 0 || ny[s] !== 0) ? along >= 0 : coverage[i] >= 0.5
      sd[i] = inside ? d : -d
    }
  }
  return sd
}

/** Distance in pixels from pixels inside a coverage mask to its boundary; 0 outside. */
export function insideDistance(
  coverage: Float32Array,
  width: number,
  height: number,
  refineWithin?: number,
): Float32Array {
  const sd = signedDistance(coverage, width, height, { insideOnly: true, refineWithin })
  for (let i = 0; i < sd.length; i++) sd[i] = coverage[i] > 0 ? Math.max(0, sd[i]) : 0
  return sd
}
