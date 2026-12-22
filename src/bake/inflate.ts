/**
 * Inflate a coverage mask like a membrane pinned to its outline: solves
 * `u − radius²·∇²u = 1` inside the shape with `u = 0` outside.
 *
 * Distance fields crease along every medial axis and change abruptly where a
 * stroke bends. The membrane has no axis: narrow shapes become low, round tubes
 * and wide ones level off to 1 a few radii from their edge, without a seam.
 */
export function inflate(mask: Float32Array, size: number, radius: number): Float32Array {
  // Coarse to fine: each level only has to add the detail the last one missed.
  const levels: { mask: Float32Array; size: number; radius: number }[] = [{ mask, size, radius }]
  for (let last = levels[0]; last.radius > 1.5 && last.size > 16; last = levels[levels.length - 1]) {
    levels.push({ mask: halve(last.mask, last.size), size: Math.ceil(last.size / 2), radius: last.radius / 2 })
  }
  let u: Float32Array | null = null
  for (let i = levels.length - 1; i >= 0; i--) {
    const level = levels[i]
    u = u ? enlarge(u, levels[i + 1].size, level.size) : level.mask.slice()
    relax(u, level.mask, level.size, level.radius, i === levels.length - 1 ? 24 : 8)
  }
  return u as Float32Array
}

function halve(src: Float32Array, size: number): Float32Array {
  const half = Math.ceil(size / 2)
  const out = new Float32Array(half * half)
  for (let y = 0; y < half; y++) {
    const y0 = y * 2 * size
    const y1 = Math.min(y * 2 + 1, size - 1) * size
    for (let x = 0; x < half; x++) {
      const x0 = x * 2
      const x1 = Math.min(x0 + 1, size - 1)
      out[y * half + x] = (src[y0 + x0] + src[y0 + x1] + src[y1 + x0] + src[y1 + x1]) * 0.25
    }
  }
  return out
}

/** Bilinear upsampling between cell centres. */
function enlarge(src: Float32Array, size: number, target: number): Float32Array {
  const out = new Float32Array(target * target)
  for (let y = 0; y < target; y++) {
    const near = (y >> 1) * size
    const far = Math.max(0, Math.min(size - 1, (y >> 1) + (y & 1 ? 1 : -1))) * size
    for (let x = 0; x < target; x++) {
      const a = x >> 1
      const b = Math.max(0, Math.min(size - 1, a + (x & 1 ? 1 : -1)))
      out[y * target + x] = (src[near + a] * 9 + (src[near + b] + src[far + a]) * 3 + src[far + b]) / 16
    }
  }
  return out
}

/** Red-black Gauss-Seidel. Partial coverage scales the solution, which keeps the outline anti-aliased. */
function relax(u: Float32Array, mask: Float32Array, size: number, radius: number, sweeps: number): void {
  const pull = radius * radius
  const inv = 1 / (1 + 4 * pull)
  for (let sweep = 0; sweep < sweeps * 2; sweep++) {
    for (let y = 0; y < size; y++) {
      const row = y * size
      const up = y > 0 ? -size : 0
      const down = y < size - 1 ? size : 0
      for (let x = (y + sweep) & 1; x < size; x += 2) {
        const i = row + x
        const m = mask[i]
        u[i] = m > 0 ? m * (1 + pull * (u[x > 0 ? i - 1 : i] + u[x < size - 1 ? i + 1 : i] + u[i + up] + u[i + down])) * inv : 0
      }
    }
  }
}
