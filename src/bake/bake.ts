/**
 * The relief bake: turns rasterised role/material masks of an SVG into the maps
 * the renderer needs. Pure, DOM-free, runs in a Web Worker.
 *
 * Output maps (all size × size):
 *  - surface  RGBA float: height (0..1), dh/dx, dh/dy (per texel), signed distance to silhouette (texels)
 *  - albedo   RGBA8: SVG colour (dilated into empty space), cavity/occlusion in alpha
 *  - weights  RGBA8: material slot weights (metal, enamel, base, accent)
 */

import { edt2dNearest, INF, insideDistance, signedDistance } from './edt'
import { inflate } from './inflate'
import { fastBlur, gaussianBlur, maskedBlur, sampleBilinear } from './filters'
import { maskChannel, type MaskPass, type maskPasses } from './masks'
import type { ProfileShape } from '../types'
import { upperMedian } from './median'

export interface BakeParams {
  /** Maximum relief height (fraction of size). */
  depth: number
  /** Outer rim wire width (fraction of size). */
  rim: number
  fillHoles: boolean
  /** Floor height relative to wire tops. */
  floor: number
  /** A value of `profileKinds`. */
  profile: number
  /** Bevel width of raised fills (fraction of size). */
  bevel: number
  /** Outer edge rounding (fraction of size). */
  edge: number
  enamelLevel: number
  enamelDome: number
  /** Dome width (fraction of size). */
  domeWidth: number
  /** Height-field smoothing in px at 512. */
  smoothing: number
}

type Pixels = Uint8ClampedArray | Uint8Array

export interface BakeInput {
  size: number
  /** Coverage masks, one per channel as listed in `maskPasses`. */
  roles: Pixels
  slotsA: Pixels
  slotsB: Pixels
  /** SVG colours with straight alpha */
  albedo: Pixels
  params: BakeParams
}

export interface BakeOutput {
  size: number
  /** Any inset coverage left after applying the rim. */
  hasInset: boolean
  surface: Float32Array
  albedo: Uint8Array
  weights: Uint8Array
  /** Object-space height (fraction of badge size) of a normalised height of 1. */
  heightScale: number
  /** Fraction of the map covered by the badge. */
  coverage: number
}

/** Wires are shaped like tubes: height above the floor ≈ this × half-width. */
const TUBE_ASPECT = 0.6

/** Shape of a pillow's foot: 0.5 meets the floor vertically, 1 meets it at a slope. */
const PILLOW_FOOT = 0.6

/** Lowest alpha whose colour is trusted: below it, canvas colours are mostly rounding noise. */
const MIN_COLOR_ALPHA = 8

/** Wire cross-sections, as `profileCurve` kinds. */
export const profileKinds = { round: 0, soft: 1, chamfer: 2, pillow: 3 } as const satisfies Record<ProfileShape, number>

export function profileCurve(t: number, kind: number): number {
  if (t <= 0) return 0
  if (t >= 1) return 1
  if (kind === profileKinds.round) {
    const u = 1 - t
    return Math.sqrt(1 - u * u)
  }
  if (kind === profileKinds.soft) return Math.sin((t * Math.PI) / 2)
  return t
}

function mask<P extends MaskPass>(input: BakeInput, pass: P, name: (typeof maskPasses)[P][number]): Float32Array {
  const src = input[pass]
  const c = maskChannel(pass, name)
  const n = input.size * input.size
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = src[i * 4 + c] / 255
  return out
}

/**
 * Fill enclosed holes: anything not reachable from the border through empty
 * pixels becomes solid. Outer-boundary pixels keep their anti-aliased coverage.
 */
export function fillHoles(union: Float32Array, size: number): Float32Array {
  const n = size * size
  const outside = new Uint8Array(n)
  const stack = new Int32Array(n)
  let sp = 0
  const seed = (i: number) => {
    if (!outside[i] && union[i] < 0.5) {
      outside[i] = 1
      stack[sp++] = i
    }
  }
  for (let x = 0; x < size; x++) {
    seed(x)
    seed((size - 1) * size + x)
  }
  for (let y = 0; y < size; y++) {
    seed(y * size)
    seed(y * size + size - 1)
  }
  while (sp > 0) {
    const i = stack[--sp]
    const x = i % size
    if (x > 0) seed(i - 1)
    if (x < size - 1) seed(i + 1)
    if (i >= size) seed(i - size)
    if (i < n - size) seed(i + size)
  }
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    if (outside[i]) {
      out[i] = union[i]
      continue
    }
    const x = i % size
    const touchesOutside =
      (x > 0 && outside[i - 1]) ||
      (x < size - 1 && outside[i + 1]) ||
      (i >= size && outside[i - size]) ||
      (i < n - size && outside[i + size])
    out[i] = touchesOutside ? union[i] : 1
  }
  return out
}

/**
 * Local half-width of raised shapes: march from each pixel up the distance
 * gradient until the distance stops growing (the medial ridge). Using it as the
 * profile radius gives crease-free round wires of any width.
 */
function localHalfWidth(
  dist: Float32Array,
  mask: Float32Array,
  wire: Float32Array,
  size: number,
  bevelPx: number,
): Float32Array {
  const n = size * size
  const out = new Float32Array(n)
  const wireCap = size * 0.15
  const step = 0.75
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      if (mask[i] <= 0.01) continue
      const d0 = dist[i]
      const cap = wire[i] >= mask[i] * 0.5 ? wireCap : bevelPx * 1.05
      const gx = (dist[x < size - 1 ? i + 1 : i] - dist[x > 0 ? i - 1 : i]) * 0.5
      const gy = (dist[y < size - 1 ? i + size : i] - dist[y > 0 ? i - size : i]) * 0.5
      const gl = Math.hypot(gx, gy)
      if (gl < 0.2) {
        out[i] = d0
        continue
      }
      const ux = (gx / gl) * step
      const uy = (gy / gl) * step
      let px = x
      let py = y
      let prev = d0
      let best = d0
      const maxSteps = Math.ceil(cap / step) + 2
      for (let s = 0; s < maxSteps && best < cap; s++) {
        px += ux
        py += uy
        const v = sampleBilinear(dist, size, size, px, py)
        if (v <= prev + 1e-3) break
        prev = v
        best = v
      }
      out[i] = best
    }
  }
  return out
}

/**
 * Whether a pixel lies inside a translucent region, so its faint colour is the
 * artwork's own. Full coverage alone does not show that: a wire also covers the
 * antialiased edge of the fill below it, where the colour fades out next door.
 */
function insideTranslucent(albedo: Pixels, union: Float32Array, size: number, i: number): boolean {
  if (union[i] < 1) return false
  const x = i % size
  const y = (i - x) / size
  if (x === 0 || y === 0 || x === size - 1 || y === size - 1) return false
  for (let row = i - size; row <= i + size; row += size) {
    for (let j = row - 1; j <= row + 1; j++) if (albedo[j * 4 + 3] < MIN_COLOR_ALPHA) return false
  }
  return true
}

export function bake(input: BakeInput): BakeOutput {
  const { size, params } = input
  const n = size * size
  const kind = params.profile
  const pillow = kind === profileKinds.pillow
  const rimPx = params.rim * size
  const bevelPx = Math.max(1, params.bevel * size)
  const edgePx = Math.max(1, params.edge * size)
  const domePx = Math.max(1, params.domeWidth * size)
  const floor = params.floor

  const wire = mask(input, 'roles', 'wire')
  // The distance transform treats every partial pixel as an edge. Use the
  // rasterized union, never the sum of independently rounded role channels.
  const up = mask(input, 'slotsB', 'elevated')
  const inset = mask(input, 'roles', 'inset')
  const flat = mask(input, 'slotsA', 'flat')
  const accent = mask(input, 'slotsA', 'accent')
  const base = mask(input, 'slotsA', 'base')
  const metal = mask(input, 'slotsB', 'metal')
  const enamel = mask(input, 'slotsB', 'enamel')

  const union = mask(input, 'roles', 'painted')
  let hasStroke = false
  for (let i = 0; i < n && !hasStroke; i++) hasStroke = wire[i] > 0
  const silhouette = params.fillHoles ? fillHoles(union, size) : union
  const backplate = new Float32Array(n)
  for (let i = 0; i < n; i++) backplate[i] = Math.max(0, silhouette[i] - union[i])

  // Only the band near the silhouette edge needs sub-pixel accuracy (alpha, rounded edge, shadow).
  const sd = signedDistance(silhouette, size, size, { refineWithin: Math.max(edgePx, rimPx) * 2 + 8 })

  if (rimPx > 0.5) {
    for (let i = 0; i < n; i++) {
      if (silhouette[i] <= 0) continue
      const band = Math.min(silhouette[i], Math.max(0, Math.min(1, rimPx + 0.5 - sd[i])))
      if (band <= 0) continue
      const keep = 1 - band
      wire[i] = Math.max(wire[i], band)
      // A rim overlapping an existing wire must not count its coverage twice.
      up[i] = Math.max(up[i], band)
      inset[i] *= keep
      flat[i] *= keep
      backplate[i] *= keep
      metal[i] = Math.max(metal[i], band)
      enamel[i] *= keep
      base[i] *= keep
      accent[i] *= keep
    }
  }

  if (pillow) {
    // The outer edge of both faces is rounded by this distance. Bend it into the
    // membrane's profile so narrow shapes round over without a central crease.
    const rounded = inflate(silhouette, size, edgePx / 2)
    for (let i = 0; i < n; i++) {
      if (sd[i] <= 0) continue
      const inner = edgePx * (1 - Math.sqrt(Math.max(0, 1 - rounded[i])))
      const t = Math.min(1, sd[i] / 3)
      sd[i] += (Math.min(inner, sd[i]) - sd[i]) * t * t * (3 - 2 * t)
    }
  }

  let hasInset = false
  for (let i = 0; i < n; i++) {
    if (inset[i] > 0) {
      hasInset = true
      break
    }
  }
  const dUp = pillow ? inflate(up, size, bevelPx) : insideDistance(up, size, size, size * 0.16)
  // Smooth the pool distance so domes don't crease along the medial axis.
  // Embossed artwork has no enamel pools. The full transform and masked blurs
  // would produce precisely zeros; avoid that work without changing any maps.
  const dIn = hasInset
    ? maskedBlur(insideDistance(inset, size, size, domePx * 1.5), inset, size, size, Math.max(1, domePx * 0.3))
    : new Float32Array(n)
  // The estimated medial radius is a slowly varying property of the wire.
  // Filter it at a consistent object-space scale so raster-sized fluctuations
  // do not turn smooth circular wires into rippled metal highlights.
  const wLocal = pillow ? dUp : maskedBlur(localHalfWidth(dUp, up, wire, size, bevelPx), up, size, size, 3 * size / 512)

  // Typical wire half-width sets the relief scale so wires come out round, not wall-like.
  const ridge: number[] = []
  for (let i = 0; i < n; i++) {
    if (!pillow && wire[i] > 0.5 && dUp[i] > 0.75 * wLocal[i] && wLocal[i] > 0.5) ridge.push(wLocal[i])
  }
  const wMedian = ridge.length > 8 ? upperMedian(ridge) : 0
  const tubeScale = wMedian > 0 ? (TUBE_ASPECT * wMedian) / size / Math.max(0.05, 1 - floor) : Infinity
  const heightScale = Math.max(params.depth * 0.2, Math.min(params.depth, tubeScale))
  // A pillow already rises less where it is narrow, so it uses the full depth.
  // Wires thinner than typical are proportionally lower, so every wire stays round.
  // A short stroke may not supply enough ridge samples. Use the requested
  // depth in that case, but keep a rim-only embossed plate's recessed trim.
  const tubeRef = wMedian > 0 || hasStroke ? (heightScale * size * Math.max(0.05, 1 - floor)) / TUBE_ASPECT : Infinity

  let h: Float32Array = new Float32Array(n)
  let covered = 0
  for (let i = 0; i < n; i++) {
    if (silhouette[i] <= 0) continue
    covered += silhouette[i]
    const e = sd[i] <= 0 ? 0 : profileCurve(sd[i] / edgePx, profileKinds.round)
    const body = floor * e
    const cu = up[i]
    const ci = inset[i]
    const cf = flat[i] + backplate[i]
    const total = cu + ci + cf
    if (total < 1e-4) {
      h[i] = body
      continue
    }
    let acc = cf * body
    if (cu > 0 && pillow) {
      acc += cu * (body + (1 - body) * Math.pow(dUp[i], PILLOW_FOOT))
    } else if (cu > 0) {
      const wf = Math.min(1, wire[i] / Math.max(cu, 1e-4))
      const wl = Math.max(0.75, wLocal[i])
      const wEff = Math.max(0.75, wf * wl + (1 - wf) * Math.min(bevelPx, wl))
      const t = dUp[i] / wEff
      const rise = wf * Math.min(1, wl / tubeRef) + (1 - wf)
      acc += cu * (body + (1 - body) * rise * profileCurve(t, kind))
    }
    if (ci > 0) {
      const t = Math.min(1, dIn[i] / domePx)
      const dome = 1 - (1 - t) * (1 - t)
      acc += ci * (body + e * (params.enamelLevel + params.enamelDome * dome))
    }
    h[i] = acc / total
  }

  const scale = size / 512
  h = gaussianBlur(h, size, size, params.smoothing * scale)

  // Cavity: how much the neighbourhood rises above each point, at two scales.
  const near = fastBlur(h, size, size, Math.max(1, size * 0.008))
  const far = fastBlur(h, size, size, Math.max(2, size * 0.03))

  const surface = new Float32Array(n * 4)
  const cavity = new Float32Array(n)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      const gx = (h[x < size - 1 ? i + 1 : i] - h[x > 0 ? i - 1 : i]) * 0.5
      const gy = (h[y < size - 1 ? i + size : i] - h[y > 0 ? i - size : i]) * 0.5
      surface[i * 4] = h[i]
      surface[i * 4 + 1] = gx
      surface[i * 4 + 2] = gy
      surface[i * 4 + 3] = sd[i]
      cavity[i] = Math.min(1, Math.max(0, near[i] - h[i]) * 2.2 + Math.max(0, far[i] - h[i]) * 1.1)
    }
  }

  // Albedo: dilate colours into transparent space so filtering never pulls in black.
  const albedo = new Uint8Array(n * 4)
  const seeds = new Float32Array(n)
  let hasOpaque = false
  for (let i = 0; i < n; i++) {
    const opaque = input.albedo[i * 4 + 3] >= 128
    seeds[i] = opaque || insideTranslucent(input.albedo, union, size, i) ? 0 : INF
    if (opaque) hasOpaque = true
  }
  const nearest = hasOpaque ? edt2dNearest(seeds, size, size) : null
  for (let i = 0; i < n; i++) {
    // A seed is its own nearest seed, so it keeps its colour.
    const src = nearest ? nearest[i] : i
    if (nearest || input.albedo[i * 4 + 3] > 0) {
      albedo[i * 4] = input.albedo[src * 4]
      albedo[i * 4 + 1] = input.albedo[src * 4 + 1]
      albedo[i * 4 + 2] = input.albedo[src * 4 + 2]
    } else {
      albedo[i * 4] = albedo[i * 4 + 1] = albedo[i * 4 + 2] = 255
    }
    albedo[i * 4 + 3] = Math.round(cavity[i] * 255)
  }

  const weights = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const m = metal[i]
    const en = enamel[i]
    const b = base[i] + backplate[i]
    const a = accent[i]
    const sum = m + en + b + a
    if (sum > 1e-3) {
      const inv = 255 / sum
      weights[i * 4] = Math.round(m * inv)
      weights[i * 4 + 1] = Math.round(en * inv)
      weights[i * 4 + 2] = Math.round(b * inv)
      weights[i * 4 + 3] = Math.round(a * inv)
    } else if (silhouette[i] > 0) {
      weights[i * 4 + 2] = 255
    }
  }

  return { size, surface, albedo, weights, heightScale, coverage: covered / n, hasInset }
}
