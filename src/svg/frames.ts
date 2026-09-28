import type { FrameShape } from '../types'

type Pt = [number, number]

const f = (n: number) => Math.round(n * 1000) / 1000

/** Closed polygon path with rounded corners. */
export function roundedPolygon(points: Pt[], radius: number): string {
  const n = points.length
  let d = ''
  for (let i = 0; i < n; i++) {
    const p = points[i]
    const prev = points[(i - 1 + n) % n]
    const next = points[(i + 1) % n]
    const lenPrev = Math.hypot(prev[0] - p[0], prev[1] - p[1])
    const lenNext = Math.hypot(next[0] - p[0], next[1] - p[1])
    const r = Math.min(radius, lenPrev / 2, lenNext / 2)
    const a: Pt = [p[0] + ((prev[0] - p[0]) / lenPrev) * r, p[1] + ((prev[1] - p[1]) / lenPrev) * r]
    const b: Pt = [p[0] + ((next[0] - p[0]) / lenNext) * r, p[1] + ((next[1] - p[1]) / lenNext) * r]
    d += `${i === 0 ? 'M' : 'L'}${f(a[0])} ${f(a[1])}Q${f(p[0])} ${f(p[1])} ${f(b[0])} ${f(b[1])}`
  }
  return `${d}Z`
}

function regular(count: number, radius: number, startDeg: number, corner: number, cx = 50, cy = 50): string {
  const pts: Pt[] = []
  for (let i = 0; i < count; i++) {
    const a = ((startDeg + (360 / count) * i) * Math.PI) / 180
    pts.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius])
  }
  return roundedPolygon(pts, corner)
}

function star(points: number, outer: number, inner: number, corner: number): string {
  const pts: Pt[] = []
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner
    const a = ((-90 + (180 / points) * i) * Math.PI) / 180
    pts.push([50 + Math.cos(a) * r, 50 + Math.sin(a) * r])
  }
  return roundedPolygon(pts, corner)
}

/** Frame outlines in a 0..100 box. */
export const framePaths: Record<FrameShape, string> = {
  circle: 'M50 3A47 47 0 1 1 50 97A47 47 0 1 1 50 3Z',
  hexagon: regular(6, 48, -90, 9),
  octagon: regular(8, 48, -67.5, 6),
  shield: 'M14 13Q50 1 86 13L86 47C86 72 70 88 50 97C30 88 14 72 14 47Z',
  square: roundedPolygon(
    [
      [5, 5],
      [95, 5],
      [95, 95],
      [5, 95],
    ],
    16,
  ),
  diamond: regular(4, 48, -90, 8),
  star: star(5, 49, 27, 5),
}
