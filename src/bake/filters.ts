/** Image filters on single-channel float images. */

/** Exact separable Gaussian blur; use for small sigmas. */
export function gaussianBlur(src: Float32Array, width: number, height: number, sigma: number): Float32Array {
  if (sigma <= 0.01) return src.slice()
  const radius = Math.max(1, Math.ceil(sigma * 3))
  const kernel = new Float32Array(radius * 2 + 1)
  let sum = 0
  for (let i = -radius; i <= radius; i++) {
    const w = Math.exp((-i * i) / (2 * sigma * sigma))
    kernel[i + radius] = w
    sum += w
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum

  const tmp = new Float32Array(width * height)
  const out = new Float32Array(width * height)
  const taps = kernel.length
  // Horizontal: clamp only near the borders.
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      let acc = 0
      if (x >= radius && x < width - radius) {
        const start = row + x - radius
        for (let k = 0; k < taps; k++) acc += src[start + k] * kernel[k]
      } else {
        for (let k = -radius; k <= radius; k++) {
          const xx = x + k < 0 ? 0 : x + k >= width ? width - 1 : x + k
          acc += src[row + xx] * kernel[k + radius]
        }
      }
      tmp[row + x] = acc
    }
  }
  // Vertical, accumulated row by row for cache-friendly access.
  for (let k = -radius; k <= radius; k++) {
    const w = kernel[k + radius]
    for (let y = 0; y < height; y++) {
      const yy = y + k < 0 ? 0 : y + k >= height ? height - 1 : y + k
      const srcRow = yy * width
      const dstRow = y * width
      for (let x = 0; x < width; x++) out[dstRow + x] += tmp[srcRow + x] * w
    }
  }
  return out
}

/** One separable box blur pass (running sums, O(n) for any radius), clamped edges. */
function boxBlurPass(src: Float32Array, dst: Float32Array, tmp: Float32Array, sums: Float64Array, width: number, height: number, r: number): void {
  const inv = 1 / (2 * r + 1)
  for (let y = 0; y < height; y++) {
    const row = y * width
    let acc = src[row] * (r + 1)
    for (let k = 1; k <= r; k++) acc += src[row + Math.min(k, width - 1)]
    for (let x = 0; x < width; x++) {
      tmp[row + x] = acc * inv
      const add = src[row + Math.min(x + r + 1, width - 1)]
      const sub = src[row + Math.max(x - r, 0)]
      acc += add - sub
    }
  }
  // Walk complete rows, not strided columns. Float64 retains the original JS
  // accumulator precision and tap order, so the final Float32 bytes agree.
  for (let x = 0; x < width; x++) sums[x] = tmp[x] * (r + 1)
  for (let k = 1; k <= r; k++) {
    const row = Math.min(k, height - 1) * width
    for (let x = 0; x < width; x++) sums[x] += tmp[row + x]
  }
  for (let y = 0; y < height; y++) {
    const row = y * width
    const addRow = Math.min(y + r + 1, height - 1) * width
    const subRow = Math.max(y - r, 0) * width
    for (let x = 0; x < width; x++) {
      dst[row + x] = sums[x] * inv
      sums[x] += tmp[addRow + x] - tmp[subRow + x]
    }
  }
}

/** Fast Gaussian approximation from three box blurs; use for large sigmas. */
export function fastBlur(src: Float32Array, width: number, height: number, sigma: number): Float32Array {
  if (sigma < 2) return gaussianBlur(src, width, height, sigma)
  // Box sizes approximating a Gaussian (Kovesi 2010).
  const n = 3
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1)
  let wl = Math.floor(wIdeal)
  if (wl % 2 === 0) wl--
  const wu = wl + 2
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4))
  // The first pass only reads src. Subsequent passes alternate two owned output
  // images, so caller inputs never become a write target.
  let a = src
  let b: Float32Array = new Float32Array(width * height)
  const second = new Float32Array(width * height)
  // Each pass overwrites the entire horizontal intermediate. Reuse it rather
  // than allocating three full images per blur (many blurs run in each bake).
  const tmp = new Float32Array(width * height)
  const sums = new Float64Array(width)
  for (let i = 0; i < n; i++) {
    const size = i < m ? wl : wu
    boxBlurPass(a, b, tmp, sums, width, height, (size - 1) >> 1)
    const t = a
    a = b
    b = i === 0 ? second : t
  }
  return a
}

/** Blur a quantity only where `mask` is set, so values don't bleed from empty space. */
export function maskedBlur(
  value: Float32Array,
  mask: Float32Array,
  width: number,
  height: number,
  sigma: number,
): Float32Array {
  const n = width * height
  const weighted = new Float32Array(n)
  for (let i = 0; i < n; i++) weighted[i] = value[i] * mask[i]
  const num = fastBlur(weighted, width, height, sigma)
  const den = fastBlur(mask, width, height, sigma)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = den[i] > 1e-4 ? num[i] / den[i] : value[i]
  return out
}

/** Bilinear sample with clamped edges. */
export function sampleBilinear(src: Float32Array, width: number, height: number, x: number, y: number): number {
  x = x < 0 ? 0 : x > width - 1 ? width - 1 : x
  y = y < 0 ? 0 : y > height - 1 ? height - 1 : y
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const x1 = x0 + 1 < width ? x0 + 1 : x0
  const y1 = y0 + 1 < height ? y0 + 1 : y0
  const fx = x - x0
  const fy = y - y0
  const a = src[y0 * width + x0]
  const b = src[y0 * width + x1]
  const c = src[y1 * width + x0]
  const d = src[y1 * width + x1]
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy
}
