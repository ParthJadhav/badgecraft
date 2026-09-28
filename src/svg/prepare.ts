/**
 * SVG front end: normalises arbitrary SVG markup and produces the render passes
 * the bake consumes. Classification uses the browser's own style engine, so
 * classes, <style> blocks, inheritance and currentColor all behave as in the
 * original artwork.
 */

import type { BadgeMode, FrameOptions, MaterialSlot } from '../types'
import { framePaths } from './frames'

const SVG_NS = 'http://www.w3.org/2000/svg'
const XLINK_NS = 'http://www.w3.org/1999/xlink'

const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'textPath', 'image'])
const NON_RENDERED =
  'defs,clipPath,mask,pattern,marker,symbol,linearGradient,radialGradient,filter,foreignObject,style,title,desc,metadata,script'

type Role = 'wire' | 'raised' | 'inset' | 'flat'

interface Geom {
  role: Role
  slot: MaterialSlot
}

interface ElementInfo {
  hidden: boolean
  shape: boolean
  image: boolean
  fill: Geom | null
  stroke: Geom | null
  outline: Geom | null
}

export interface PrepareOptions {
  mode: BadgeMode
  color: string
  frame: FrameOptions | null
  /** Wire width around filled shapes as a fraction of the badge, or 'auto'. */
  outline: number | 'auto'
  /** Outline width used when `outline` is 'auto' and the artwork calls for it. */
  autoOutline: number
}

export interface PreparedSvg {
  roles: string
  slotsA: string
  slotsB: string
  albedo: string
  mode: 'cloisonne' | 'embossed'
  outline: number
}

/** Make loosely written SVG parseable as XML (missing namespaces are common in the wild). */
function ensureNamespaces(source: string): string {
  return source.replace(/<svg\b[^>]*>/i, (tag) => {
    let out = tag
    if (!/\sxmlns\s*=/.test(out)) out = out.replace(/<svg/i, `<svg xmlns="${SVG_NS}"`)
    if (/xlink:/.test(source) && !/xmlns:xlink\s*=/.test(out)) out = out.replace(/<svg/i, `<svg xmlns:xlink="${XLINK_NS}"`)
    return out
  })
}

export function parseSvg(source: string): Element {
  const doc = new DOMParser().parseFromString(ensureNamespaces(source), 'image/svg+xml')
  const root = doc.documentElement
  if (!root || root.localName !== 'svg' || root.namespaceURI !== SVG_NS || doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('metallic-badge: the input is not a valid SVG document')
  }
  // Classification attaches artwork to a live document. Strip executable
  // content before importing it, including handlers nested inside defs.
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el.namespaceURI !== SVG_NS || ['script', 'foreignObject', 'animate', 'animateMotion', 'animateTransform', 'set', 'discard'].includes(el.localName)) {
      el.remove()
      continue
    }
    for (const attr of [...el.attributes]) {
      if (/^on/i.test(attr.localName)) el.removeAttributeNode(attr)
      else if (attr.localName === 'href') {
        const value = attr.value.trim()
        const embeddedImage = el.localName === 'image' && /^data:image\//i.test(value)
        if (!value.startsWith('#') && !embeddedImage) el.removeAttributeNode(attr)
      }
    }
  }
  return root
}

type Box = [number, number, number, number]

function readViewBox(svg: Element): Box | null {
  const vb = svg.getAttribute('viewBox')
  if (vb) {
    const p = vb.trim().split(/[\s,]+/).map(Number)
    if (p.length === 4 && p.every(Number.isFinite) && p[2] > 0 && p[3] > 0) return p as Box
  }
  const w = svg.getAttribute('width')
  const h = svg.getAttribute('height')
  if (w && h && !w.includes('%') && !h.includes('%')) {
    const pw = parseFloat(w)
    const ph = parseFloat(h)
    if (pw > 0 && ph > 0) return [0, 0, pw, ph]
  }
  return null
}

function hrefOf(el: Element): string | null {
  return el.getAttribute('href') ?? el.getAttributeNS(XLINK_NS, 'href')
}

/** Replace <use> with real copies so every instance can be styled independently. */
function inlineUses(root: Element): void {
  for (let pass = 0; pass < 4; pass++) {
    const uses = [...root.getElementsByTagNameNS(SVG_NS, 'use')].filter((u) => !u.closest(NON_RENDERED))
    if (uses.length === 0) return
    for (const use of uses) {
      const href = hrefOf(use)
      const target = href?.startsWith('#') ? [...root.querySelectorAll('[id]')].find((el) => el.id === href.slice(1)) : null
      if (!target || target.contains(use)) {
        use.remove()
        continue
      }
      const doc = use.ownerDocument
      const x = use.getAttribute('x') ?? '0'
      const y = use.getAttribute('y') ?? '0'
      const group = doc.createElementNS(SVG_NS, 'g')
      for (const attr of [...use.attributes]) {
        if (['href', 'xlink:href', 'x', 'y', 'width', 'height', 'transform'].includes(attr.name)) continue
        group.setAttribute(attr.name, attr.value)
      }
      const transform = `${use.getAttribute('transform') ?? ''} translate(${x} ${y})`.trim()
      group.setAttribute('transform', transform)
      if (target.localName === 'symbol') {
        const inner = doc.createElementNS(SVG_NS, 'svg')
        inner.setAttribute('width', use.getAttribute('width') ?? target.getAttribute('width') ?? '100%')
        inner.setAttribute('height', use.getAttribute('height') ?? target.getAttribute('height') ?? '100%')
        for (const name of ['viewBox', 'preserveAspectRatio']) {
          const v = target.getAttribute(name)
          if (v) inner.setAttribute(name, v)
        }
        inner.setAttribute('overflow', 'visible')
        for (const child of [...target.childNodes]) inner.appendChild(child.cloneNode(true))
        group.appendChild(inner)
      } else {
        const copy = target.cloneNode(true) as Element
        copy.removeAttribute('id')
        group.appendChild(copy)
      }
      use.replaceWith(group)
    }
  }
}

function composeFrame(user: Element, userBox: Box, frame: FrameOptions): Element {
  const doc = user.ownerDocument
  const root = doc.createElementNS(SVG_NS, 'svg')
  root.setAttribute('viewBox', '0 0 100 100')
  const d = frame.path ?? framePaths[frame.shape ?? 'circle'] ?? framePaths.circle

  const plate = doc.createElementNS(SVG_NS, 'path')
  plate.setAttribute('d', d)
  plate.setAttribute('fill', '#000')
  plate.setAttribute('data-relief', 'flat')
  plate.setAttribute('data-material', frame.material ?? 'base')
  plate.setAttribute('data-mb-frame', '')
  root.appendChild(plate)

  if (frame.innerRing && frame.innerRing > 0) {
    const width = frame.innerRing * 100
    const s = 0.84
    const ring = doc.createElementNS(SVG_NS, 'path')
    ring.setAttribute('d', d)
    ring.setAttribute('fill', 'none')
    ring.setAttribute('stroke', '#fff')
    ring.setAttribute('stroke-width', String(width / s))
    ring.setAttribute('stroke-linejoin', 'round')
    ring.setAttribute('transform', `translate(50 50) scale(${s}) translate(-50 -50)`)
    ring.setAttribute('data-material', 'metal')
    ring.setAttribute('data-mb-frame', '')
    root.appendChild(ring)
  }

  const pad = Math.min(0.45, Math.max(0, frame.padding ?? 0.22)) * 100
  const inner = doc.createElementNS(SVG_NS, 'svg')
  for (const attr of [...user.attributes]) {
    if (/^(xmlns(:.*)?|width|height|x|y|viewBox|preserveAspectRatio|version|baseProfile)$/.test(attr.name)) continue
    inner.setAttribute(attr.name, attr.value)
  }
  inner.setAttribute('x', String(pad))
  inner.setAttribute('y', String(pad))
  inner.setAttribute('width', String(100 - 2 * pad))
  inner.setAttribute('height', String(100 - 2 * pad))
  inner.setAttribute('viewBox', userBox.join(' '))
  inner.setAttribute('preserveAspectRatio', 'xMidYMid meet')
  inner.setAttribute('overflow', 'visible')
  while (user.firstChild) inner.appendChild(user.firstChild)
  root.appendChild(inner)
  return root
}

function attrUp(el: Element, name: string): string | null {
  return el.closest(`[${name}]`)?.getAttribute(name) ?? null
}

const defaultSlot: Record<Role, MaterialSlot> = { wire: 'metal', raised: 'metal', inset: 'enamel', flat: 'base' }
const SLOTS = new Set<MaterialSlot>(['metal', 'enamel', 'base', 'accent'])

function slotFor(el: Element, specific: string, role: Role): MaterialSlot {
  const v = (el.getAttribute(specific) ?? attrUp(el, specific) ?? attrUp(el, 'data-material')) as MaterialSlot | null
  return v && SLOTS.has(v) ? v : defaultSlot[role]
}

function paintVisible(paint: string, opacity: string): boolean {
  if (!paint || paint === 'none') return false
  if (/^rgba\(.*,\s*0\)$/.test(paint) || paint === 'transparent') return false
  return parseFloat(opacity || '1') > 0.004
}

type PassKind = 'roles' | 'slotsA' | 'slotsB' | 'albedo'

function passColor(kind: PassKind, g: Geom): string {
  const on = (b: boolean) => (b ? 'ff' : '00')
  if (kind === 'roles') return `#${on(g.role === 'wire')}${on(g.role === 'raised')}${on(g.role === 'inset')}`
  if (kind === 'slotsA') return `#${on(g.role === 'flat')}${on(g.slot === 'accent')}${on(g.slot === 'base')}`
  return `#${on(g.slot === 'metal')}${on(g.slot === 'enamel')}00`
}

function buildPass(
  root: Element,
  infos: ElementInfo[],
  kind: PassKind,
  outlinePx: number,
): string {
  const clone = root.cloneNode(true) as Element
  const doc = clone.ownerDocument
  const tagged = clone.querySelectorAll('[data-mb-i]')
  const solidFilters = new Map<string, string>()
  const solidFilter = (color: string) => {
    let id = solidFilters.get(color)
    if (!id) {
      id = `mb-solid-${color.slice(1)}`
      solidFilters.set(color, id)
    }
    return `url(#${id})`
  }

  for (const el of tagged) {
    const info = infos[Number(el.getAttribute('data-mb-i'))]
    el.removeAttribute('data-mb-i')
    let css = el.getAttribute('style') ?? ''
    if (css && !css.trim().endsWith(';')) css += ';'
    if (info.hidden) {
      el.setAttribute('style', `${css}display:none !important;`)
      continue
    }
    if (kind === 'albedo') {
      css += 'filter:none !important;mix-blend-mode:normal !important;'
      if (info.shape) {
        if (!info.fill && !info.image) css += 'fill:none !important;'
        if (!info.stroke || info.stroke.slot === 'metal') css += 'stroke:none !important;'
        if (info.image && !info.fill) css += 'display:none !important;'
      }
      el.setAttribute('style', css)
      continue
    }
    css += 'opacity:1 !important;filter:none !important;mix-blend-mode:normal !important;'
    if (info.shape) {
      css += 'fill-opacity:1 !important;stroke-opacity:1 !important;marker:none !important;'
      if (info.image) {
        css += info.fill ? `filter:${solidFilter(passColor(kind, info.fill))} !important;` : 'display:none !important;'
      } else {
        css += info.fill ? `fill:${passColor(kind, info.fill)} !important;` : 'fill:none !important;'
        if (info.stroke) css += `stroke:${passColor(kind, info.stroke)} !important;`
        else if (info.outline) {
          css +=
            `stroke:${passColor(kind, info.outline)} !important;stroke-width:${outlinePx}px !important;` +
            'vector-effect:non-scaling-stroke !important;stroke-linejoin:round !important;stroke-linecap:round !important;stroke-dasharray:none !important;'
        } else css += 'stroke:none !important;'
      }
    }
    el.setAttribute('style', css)
  }

  // A root background (e.g. style="background:#fff") would paint over the masks.
  const rootCss = clone.getAttribute('style') ?? ''
  clone.setAttribute('style', `${rootCss}${rootCss && !rootCss.trim().endsWith(';') ? ';' : ''}background:none !important;`)

  if (solidFilters.size > 0) {
    const defs = doc.createElementNS(SVG_NS, 'defs')
    for (const [color, id] of solidFilters) {
      const filter = doc.createElementNS(SVG_NS, 'filter')
      filter.setAttribute('id', id)
      filter.setAttribute('color-interpolation-filters', 'sRGB')
      const flood = doc.createElementNS(SVG_NS, 'feFlood')
      flood.setAttribute('flood-color', color)
      const comp = doc.createElementNS(SVG_NS, 'feComposite')
      comp.setAttribute('in2', 'SourceAlpha')
      comp.setAttribute('operator', 'in')
      filter.append(flood, comp)
      defs.appendChild(filter)
    }
    clone.insertBefore(defs, clone.firstChild)
  }
  return new XMLSerializer().serializeToString(clone)
}

/**
 * Normalise the SVG, classify every painted shape into relief roles and
 * material slots, and emit the four render passes at `size` pixels.
 */
export function prepareSvg(source: string, options: PrepareOptions, size: number): PreparedSvg {
  if (typeof document === 'undefined') throw new Error('metallic-badge: SVG preparation needs a browser DOM')
  let root = document.importNode(parseSvg(source), true)

  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText =
    'position:fixed;left:-10000px;top:-10000px;width:64px;height:64px;overflow:hidden;opacity:0;pointer-events:none;contain:strict;'
  host.style.color = options.color
  const shadow = host.attachShadow({ mode: 'open' })
  ;(document.body ?? document.documentElement).appendChild(host)

  try {
    inlineUses(root)
    shadow.appendChild(root)
    let box = readViewBox(root)
    if (!box) {
      const bb = (root as SVGGraphicsElement).getBBox?.()
      box = bb && bb.width > 0 && bb.height > 0 ? [bb.x, bb.y, bb.width, bb.height] : [0, 0, 100, 100]
    }

    if (options.frame) {
      const framed = composeFrame(root, box, options.frame)
      root.replaceWith(framed)
      root = framed
      box = [0, 0, 100, 100]
    }

    // Pass 1: gather element facts with the browser's computed styles.
    const all = [...root.querySelectorAll('*')].filter((el) => !el.closest(NON_RENDERED))
    const hiddenCache = new Map<Element, boolean>()
    const isHidden = (el: Element | null): boolean => {
      if (!el || el === root.parentNode) return false
      const cached = hiddenCache.get(el)
      if (cached !== undefined) return cached
      const cs = getComputedStyle(el)
      const hidden =
        cs.display === 'none' || parseFloat(cs.opacity || '1') <= 0.004 || (el !== root && isHidden(el.parentElement))
      hiddenCache.set(el, hidden)
      return hidden
    }

    interface Raw {
      el: Element
      hidden: boolean
      shape: boolean
      image: boolean
      hasFill: boolean
      hasStroke: boolean
      fillPaint: string
      frame: boolean
    }
    const raws: Raw[] = all.map((el) => {
      const shape = SHAPES.has(el.localName)
      const image = el.localName === 'image'
      const hidden = isHidden(el) || (shape && getComputedStyle(el).visibility === 'hidden')
      let hasFill = false
      let hasStroke = false
      let fillPaint = ''
      if (shape && !hidden) {
        const cs = getComputedStyle(el)
        hasFill = image || (el.localName !== 'line' && paintVisible(cs.fill, cs.fillOpacity))
        hasStroke = !image && paintVisible(cs.stroke, cs.strokeOpacity) && parseFloat(cs.strokeWidth) > 0
        fillPaint = cs.fill
      }
      return { el, hidden, shape, image, hasFill, hasStroke, fillPaint, frame: !!el.closest('[data-mb-frame]') }
    })

    // Resolve the mode.
    const art = raws.filter((r) => r.shape && !r.hidden && !r.frame)
    const hasStrokes = art.some((r) => r.hasStroke && attrUp(r.el, 'data-stroke-relief') !== 'none')
    const fillColors = new Set(art.filter((r) => r.hasFill && !r.image).map((r) => r.fillPaint))
    const hasImages = art.some((r) => r.image)
    const mode: 'cloisonne' | 'embossed' =
      options.mode !== 'auto'
        ? options.mode
        : hasStrokes || hasImages || fillColors.size > 1 || [...fillColors].some((paint) => paint.startsWith('url('))
          ? 'cloisonne'
          : 'embossed'
    // Multi-colour artwork without strokes has nothing separating its colours: add wires.
    const outline =
      options.outline === 'auto'
        ? mode === 'cloisonne' && !hasStrokes && fillColors.size > 1
          ? options.autoOutline
          : 0
        : Math.max(0, options.outline)

    const infos: ElementInfo[] = raws.map((r) => {
      const info: ElementInfo = { hidden: r.hidden, shape: r.shape, image: r.image, fill: null, stroke: null, outline: null }
      if (r.hidden || !r.shape) return info
      if (r.hasFill) {
        const relief = attrUp(r.el, 'data-relief') ?? (mode === 'embossed' ? 'raised' : 'inset')
        if (relief === 'raised' || relief === 'inset' || relief === 'flat') {
          info.fill = { role: relief, slot: slotFor(r.el, 'data-fill-material', relief) }
        }
      }
      if (r.hasStroke) {
        const relief = attrUp(r.el, 'data-stroke-relief') ?? 'raised'
        const role: Role | null = relief === 'raised' ? 'wire' : relief === 'inset' || relief === 'flat' ? relief : null
        if (role) info.stroke = { role, slot: slotFor(r.el, 'data-stroke-material', role) }
      } else if (outline > 0 && info.fill && info.fill.role === 'inset' && !r.image && !r.frame) {
        info.outline = { role: 'wire', slot: slotFor(r.el, 'data-stroke-material', 'wire') }
      }
      return info
    })
    all.forEach((el, i) => el.setAttribute('data-mb-i', String(i)))

    // Square, padded viewport so strokes, rims and the distance field have room.
    const margin = 0.03 + outline * 0.6
    const [bx, by, bw, bh] = box
    const side = Math.max(bw, bh) * (1 + 2 * margin)
    root.setAttribute('viewBox', `${bx + bw / 2 - side / 2} ${by + bh / 2 - side / 2} ${side} ${side}`)
    root.setAttribute('width', String(size))
    root.setAttribute('height', String(size))
    root.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    root.removeAttribute('x')
    root.removeAttribute('y')
    if (!root.getAttribute('color')) root.setAttribute('color', options.color)

    const outlinePx = outline * size
    return {
      roles: buildPass(root, infos, 'roles', outlinePx),
      slotsA: buildPass(root, infos, 'slotsA', outlinePx),
      slotsB: buildPass(root, infos, 'slotsB', outlinePx),
      albedo: buildPass(root, infos, 'albedo', outlinePx),
      mode,
      outline,
    }
  } finally {
    host.remove()
  }
}
