// Preserved pre-optimization column traversal and allocations. Keep this
// oracle independent of the production row-wise implementation.
export function referenceGaussianBlur(src: Float32Array, width: number, height: number, sigma: number): Float32Array {
  if (sigma <= 0.01) return src.slice()
  const radius = Math.max(1, Math.ceil(sigma * 3))
  const kernel = new Float32Array(radius * 2 + 1)
  let sum = 0
  for (let i = -radius; i <= radius; i++) {
    const weight = Math.exp((-i * i) / (2 * sigma * sigma))
    kernel[i + radius] = weight
    sum += weight
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum
  const tmp = new Float32Array(width * height)
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      let acc = 0
      for (let k = -radius; k <= radius; k++) {
        const xx = Math.max(0, Math.min(width - 1, x + k))
        acc += src[row + xx] * kernel[k + radius]
      }
      tmp[row + x] = acc
    }
  }
  // Preserve the original tap-first traversal and per-tap Float32 rounding.
  for (let k = -radius; k <= radius; k++) {
    const weight = kernel[k + radius]
    for (let y = 0; y < height; y++) {
      const srcRow = Math.max(0, Math.min(height - 1, y + k)) * width
      const dstRow = y * width
      for (let x = 0; x < width; x++) out[dstRow + x] += tmp[srcRow + x] * weight
    }
  }
  return out
}

/** One separable box blur pass (running sums, O(n) for any radius), clamped edges. */
function boxBlurPass(src: Float32Array, dst: Float32Array, width: number, height: number, r: number): void {
  const tmp = new Float32Array(width * height)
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
  for (let x = 0; x < width; x++) {
    let acc = tmp[x] * (r + 1)
    for (let k = 1; k <= r; k++) acc += tmp[Math.min(k, height - 1) * width + x]
    for (let y = 0; y < height; y++) {
      dst[y * width + x] = acc * inv
      const add = tmp[Math.min(y + r + 1, height - 1) * width + x]
      const sub = tmp[Math.max(y - r, 0) * width + x]
      acc += add - sub
    }
  }
}

/** Fast Gaussian approximation from three box blurs; use for large sigmas. */
export function referenceFastBlur(src: Float32Array, width: number, height: number, sigma: number): Float32Array {
  if (sigma < 2) return referenceGaussianBlur(src, width, height, sigma)
  // Box sizes approximating a Gaussian (Kovesi 2010).
  const n = 3
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1)
  let wl = Math.floor(wIdeal)
  if (wl % 2 === 0) wl--
  const wu = wl + 2
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4))
  let a = src.slice()
  let b = new Float32Array(width * height)
  for (let i = 0; i < n; i++) {
    const size = i < m ? wl : wu
    boxBlurPass(a, b, width, height, (size - 1) >> 1)
    const t = a
    a = b
    b = t
  }
  return a
}
