export type RGB = [number, number, number]

let probe: CanvasRenderingContext2D | null | undefined

const channel = String.raw`[+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?%?`
const commaRgb = String.raw`${channel}(?:\s*,\s*${channel}){2,3}`
const spaceRgb = String.raw`${channel}(?:\s+${channel}){2}(?:\s*\/\s*${channel})?`
const numericRgb = new RegExp(String.raw`^rgba?\(\s*(?:${commaRgb}|${spaceRgb})\s*\)$`, 'i')

function isSimpleColor(color: string): boolean {
  return color.startsWith('#') || numericRgb.test(color)
}

function normalizeWithCanvas(color: string): string | null {
  if (probe === undefined) {
    probe = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
  }
  if (!probe) return null
  probe.fillStyle = '#000000'
  probe.fillStyle = color
  const a = String(probe.fillStyle)
  probe.fillStyle = '#ffffff'
  probe.fillStyle = color
  const b = String(probe.fillStyle)
  // An invalid colour leaves the previous value in place, so the two differ.
  if (a !== b) return null
  // Modern CSS colours (oklch, lab, color(display-p3 ...)) need conversion
  // through the canvas's sRGB pixel buffer; fillStyle may preserve their syntax.
  if (!isSimpleColor(a)) {
    probe.clearRect(0, 0, 1, 1)
    probe.fillRect(0, 0, 1, 1)
    const p = probe.getImageData(0, 0, 1, 1).data
    return `rgb(${p[0]},${p[1]},${p[2]})`
  }
  return a
}

/** Parse any CSS colour to sRGB components in 0..1. Falls back to white. */
export function parseColor(color: string | undefined, fallback: RGB = [1, 1, 1]): RGB {
  if (!color) return fallback
  let c = color.trim()
  const normalized = isSimpleColor(c) ? c : normalizeWithCanvas(c)
  if (!normalized) return fallback
  c = normalized
  if (c[0] === '#') {
    let hex = c.slice(1)
    if (!/^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(hex)) return fallback
    if (hex.length === 3 || hex.length === 4) hex = [...hex.slice(0, 3)].map((h) => h + h).join('')
    if (hex.length >= 6) {
      const v = parseInt(hex.slice(0, 6), 16)
      if (!Number.isNaN(v)) return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
    }
    return fallback
  }
  const parts = c.slice(c.indexOf('(') + 1, -1).trim().split(/[\s,/]+/)
  const ch = parts.slice(0, 3).map((p) => (p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p) / 255))
  if (ch.every((v) => Number.isFinite(v))) return ch.map((v) => Math.max(0, Math.min(1, v))) as RGB
  return fallback
}

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

export function linearRgb(color: string | undefined, fallback?: RGB): RGB {
  const [r, g, b] = parseColor(color, fallback)
  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)]
}
