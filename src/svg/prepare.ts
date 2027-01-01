/**
 * SVG front end: normalises arbitrary SVG markup and produces the render passes
 * the bake consumes. Classification uses the browser's own style engine, so
 * classes, <style> blocks, inheritance and currentColor all behave as in the
 * original artwork.
 */

import { maskPasses, type MaskPass } from '../bake/masks'
import { defaults } from '../options'
import type { BadgeMode, MaterialSlot } from '../types'

export const SVG_NS = 'http://www.w3.org/2000/svg'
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

/** A frame with every choice made: the outline path, artwork inset, inner ring and backplate slot. */
export interface ResolvedFrame {
  path: string
  padding: number
  innerRing: number
  material: MaterialSlot
}

export interface PrepareOptions {
  mode: BadgeMode
  color: string
  frame: ResolvedFrame | null
  /** Wire width around filled shapes as a fraction of the badge, or 'auto'. */
  outline: number | 'auto'
  /** Keep the paint of metal strokes, for metal that takes its colour from the SVG. */
  strokeColors?: boolean
}

export interface PreparedSvg {
  roles: string
  slotsA: string
  slotsB: string
  albedo: string
  mode: 'cloisonne' | 'embossed'
  outline: number
}

/**
 * Make loosely written SVG parseable as XML (missing namespaces are common in the wild).
 * Prefixed roots like <svg:svg> are left alone: they already need a declaration of their own.
 */
export function ensureNamespaces(source: string): string {
  return source.replace(/<svg(?=[\s/>])[^>]*>/i, (tag) => {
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
    throw new Error('badgecraft: the input is not a valid SVG document')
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

const pathData = /^[MmZzLlHhVvCcSsQqTtAaEe\d\s.,+-]+$/
const hexColor = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i

const staticElements = /^(svg|g|path|rect|circle|ellipse|line|polyline|polygon|defs|linearGradient|radialGradient|stop)$/
const numericAttributes = /^(viewBox|width|height|points|x[12]?|y[12]?|cx|cy|r[xy]?|offset|stroke-width|opacity|fill-opacity|stroke-opacity|stop-opacity)$/

/**
 * Only skip reclassification for simple, self-contained vector artwork.
 * Check parsed attributes so XML escapes cannot hide CSS dependencies.
 * Shadow DOM still inherits custom properties and can depend on page fonts.
 */
export function isStaticArtwork(source: string, { color, frame }: PrepareOptions, { allowCurrentColor = true } = {}): boolean {
  if (!hexColor.test(color) || (frame && !pathData.test(frame.path))) return false
  if (allowCurrentColor) return hasStaticAttributes(source, true)

  // Keep key generation cheap for large artwork and skip XML declarations,
  // processing instructions and DTDs. Only memoize the last small source.
  if (source.length > 16_384 || source.includes('<!') || source.includes('<?')) return false
  if (lastPaint?.source !== source) {
    lastPaint = { source, fixed: !source.includes('currentColor') && hasStaticAttributes(source, false) }
  }
  return lastPaint.fixed
}

let lastPaint: { source: string; fixed: boolean } | undefined

function hasStaticAttributes(source: string, allowCurrentColor: boolean): boolean {
  const root = parseSvg(source)
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (!staticElements.test(el.localName)) return false
    for (const { name, value } of el.attributes) {
      if (name === 'xmlns' || name === 'id' || name.startsWith('data-')) continue
      if (name === 'd' && pathData.test(value)) continue
      if (name === 'transform' && /^(rotate|translate|scale|matrix)\([\d\s.,eE+-]+\)$/.test(value)) continue
      if (/^(fill|stroke|color|stop-color)$/.test(name) &&
          (hexColor.test(value) || /^(none|url\(#[\w-]+\))$/.test(value) || (allowCurrentColor && value === 'currentColor'))) continue
      if (numericAttributes.test(name) && /^[\d\s.,%eE+-]+$/.test(value)) continue
      return false
    }
  }
  return true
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
    // Resolved to user units: "50mm" is about 189 of them, not 50.
    const pw = (svg as SVGSVGElement).width.baseVal.value
    const ph = (svg as SVGSVGElement).height.baseVal.value
    if (pw > 0 && ph > 0) return [0, 0, pw, ph]
  }
  return null
}

function hrefOf(el: Element): string | null {
  return el.getAttribute('href') ?? el.getAttributeNS(XLINK_NS, 'href')
}

/** Copy an attribute with its namespace, or "inkscape:label" would serialize with an undeclared prefix. */
function copyAttribute(to: Element, attr: Attr): void {
  to.setAttributeNS(attr.namespaceURI, attr.name, attr.value)
}

/**
 * An offset in user units, because transforms reject percentages and units.
 * Those resolve against the nearest viewport, so the <use> must be in the document.
 */
function useOffset(use: Element, axis: 'x' | 'y'): number {
  const number = Number(use.getAttribute(axis) ?? 0)
  return Number.isFinite(number) ? number : (use as SVGUseElement)[axis].baseVal.value
}

/** Replace <use> with real copies so every instance can be styled independently. */
function inlineUses(root: Element): void {
  // Copies keep their ids so "#id" CSS still matches them. Look targets up
  // before the first copy exists, or a later <use> would resolve to a copy.
  const targets = new Map<string, Element>()
  for (const el of root.querySelectorAll('[id]')) if (!targets.has(el.id)) targets.set(el.id, el)
  for (let pass = 0; pass < 4; pass++) {
    const uses = [...root.getElementsByTagNameNS(SVG_NS, 'use')].filter((u) => !u.closest(NON_RENDERED))
    if (uses.length === 0) return
    for (const use of uses) {
      // Went away with a <use> around it, whose children are never drawn.
      if (!root.contains(use)) continue
      const href = hrefOf(use)
      const target = href?.startsWith('#') ? targets.get(href.slice(1)) : null
      if (!target || target.contains(use)) {
        use.remove()
        continue
      }
      const doc = use.ownerDocument
      const group = doc.createElementNS(SVG_NS, 'g')
      for (const attr of [...use.attributes]) {
        if (['href', 'xlink:href', 'x', 'y', 'width', 'height', 'transform'].includes(attr.name)) continue
        copyAttribute(group, attr)
      }
      const transform = `${use.getAttribute('transform') ?? ''} translate(${useOffset(use, 'x')} ${useOffset(use, 'y')})`.trim()
      group.setAttribute('transform', transform)
      if (target.localName === 'symbol') {
        const inner = doc.createElementNS(SVG_NS, 'svg')
        // The symbol's own presentation (fill, stroke, class, style) is inherited by its children.
        for (const attr of [...target.attributes]) {
          if (!/^(x|y|width|height|refX|refY)$/.test(attr.name)) copyAttribute(inner, attr)
        }
        inner.setAttribute('width', use.getAttribute('width') ?? target.getAttribute('width') ?? '100%')
        inner.setAttribute('height', use.getAttribute('height') ?? target.getAttribute('height') ?? '100%')
        inner.setAttribute('overflow', 'visible')
        for (const child of [...target.childNodes]) inner.appendChild(child.cloneNode(true))
        group.appendChild(inner)
      } else {
        group.appendChild(target.cloneNode(true))
      }
      use.replaceWith(group)
    }
  }
}

/**
 * Artwork colours are often custom properties on :root. Classification runs in
 * a shadow tree, where :root matches nothing, so let it match the artwork too.
 */
function scopeRootRules(root: Element): void {
  root.setAttribute('data-mb-root', '')
  for (const style of root.querySelectorAll('style')) {
    if (style.textContent?.includes(':root')) {
      // Only in selectors, where a "{" comes next: url(#:root) must stay as it is.
      style.textContent = style.textContent.replace(/:root\b(?=[^;{}]*\{)/g, ':is(:root,[data-mb-root])')
    }
  }
}

/**
 * Give an element we add styles the artwork's own stylesheet can't change:
 * its "svg" and "path" rules match our wrapper and backplate as well.
 */
function pinStyles(el: Element, styles: Record<string, string>): void {
  for (const [name, value] of Object.entries(styles)) (el as SVGElement).style.setProperty(name, value, 'important')
}

const PINNED_SHAPE = {
  display: 'inline',
  visibility: 'visible',
  opacity: '1',
  'fill-opacity': '1',
  'stroke-opacity': '1',
  'stroke-dasharray': 'none',
  'clip-path': 'none',
  mask: 'none',
}

/** The document root that holds the nested artwork. */
function createOuter(doc: Document, color: string): Element {
  const outer = doc.createElementNS(SVG_NS, 'svg')
  pinStyles(outer, { all: 'initial', color })
  return outer
}

const ROOT_PRESENTATION = [
  'display', 'visibility', 'opacity', 'color', 'transform',
  'fill', 'fill-opacity', 'stroke', 'stroke-opacity', 'stroke-width',
]

function readPresentation(el: Element): Record<string, string> {
  const computed = getComputedStyle(el)
  return Object.fromEntries(ROOT_PRESENTATION.map((name) => [name, computed.getPropertyValue(name)]))
}

/**
 * Rules for nested SVGs, like "svg > svg", start matching the artwork's root
 * once it is nested. Undo what they changed, and only that: pinning a value
 * that still holds would turn an inherited currentColor into a fixed color.
 */
function restorePresentation(el: Element, before: Record<string, string>): void {
  const after = readPresentation(el)
  pinStyles(el, Object.fromEntries(Object.entries(before).filter(([name, value]) => after[name] !== value)))
}

/** Move the artwork into a nested <svg> that keeps its own coordinate system. */
function nestArtwork(user: Element, userBox: Box, [x, y, width, height]: Box): Element {
  const inner = user.ownerDocument.createElementNS(SVG_NS, 'svg')
  for (const attr of [...user.attributes]) {
    if (/^(xmlns(:.*)?|width|height|x|y|viewBox|preserveAspectRatio|version|baseProfile)$/.test(attr.name)) continue
    copyAttribute(inner, attr)
  }
  // Set as styles too: a page-sized "width: 1em" on the artwork's root would
  // otherwise win over the attributes and shrink the nested viewport.
  for (const [name, value] of Object.entries({ x, y, width, height })) {
    inner.setAttribute(name, String(value))
    pinStyles(inner, { [name]: `${value}px` })
  }
  pinStyles(inner, { overflow: 'visible' })
  inner.setAttribute('viewBox', userBox.join(' '))
  inner.setAttribute('preserveAspectRatio', 'xMidYMid meet')
  while (user.firstChild) inner.appendChild(user.firstChild)
  return inner
}

function composeFrame(user: Element, userBox: Box, frame: ResolvedFrame, color: string): Element {
  const doc = user.ownerDocument
  const root = createOuter(doc, color)
  root.setAttribute('viewBox', '0 0 100 100')
  const d = frame.path

  const plate = doc.createElementNS(SVG_NS, 'path')
  plate.setAttribute('d', d)
  plate.setAttribute('fill', '#000')
  pinStyles(plate, { ...PINNED_SHAPE, fill: '#000', stroke: 'none' })
  plate.setAttribute('data-relief', 'flat')
  plate.setAttribute('data-material', frame.material)
  plate.setAttribute('data-mb-frame', '')
  root.appendChild(plate)

  if (frame.innerRing > 0) {
    const width = frame.innerRing * 100
    const s = 0.84
    const ring = doc.createElementNS(SVG_NS, 'path')
    ring.setAttribute('d', d)
    ring.setAttribute('fill', 'none')
    ring.setAttribute('stroke', '#fff')
    ring.setAttribute('stroke-width', String(width / s))
    ring.setAttribute('stroke-linejoin', 'round')
    pinStyles(ring, {
      ...PINNED_SHAPE,
      fill: 'none',
      stroke: '#fff',
      'stroke-width': `${width / s}px`,
      'stroke-linejoin': 'round',
    })
    ring.setAttribute('transform', `translate(50 50) scale(${s}) translate(-50 -50)`)
    ring.setAttribute('data-material', 'metal')
    ring.setAttribute('data-mb-frame', '')
    root.appendChild(ring)
  }

  const pad = frame.padding * 100
  const inner = nestArtwork(user, userBox, [pad, pad, 100 - 2 * pad, 100 - 2 * pad])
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

type PassKind = MaskPass | 'albedo'

function passColor(kind: MaskPass, g: Geom): string {
  const names: readonly string[] = maskPasses[kind]
  // Paint both raised roles into a single channel. At their shared edge,
  // independently antialiased wire and fill bytes can add up to 254, not 255.
  const on = (channel: number) => {
    const name = names[channel]
    // Likewise every shape paints the silhouette, which keeps artwork on a plate
    // from cutting hairline gaps into it.
    if (name === 'painted') return 'ff'
    if (name === 'elevated') return g.role === 'wire' || g.role === 'raised' ? 'ff' : '00'
    return name === g.role || name === g.slot ? 'ff' : '00'
  }
  return `#${on(0)}${on(1)}${on(2)}`
}

function buildPass(
  root: Element,
  infos: ElementInfo[],
  kind: PassKind,
  outlinePx: number,
  strokeColors = false,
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
        if (!info.stroke || (info.stroke.slot === 'metal' && !strokeColors)) css += 'stroke:none !important;'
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
  if (typeof document === 'undefined') throw new Error('badgecraft: SVG preparation needs a browser DOM')
  let root = document.importNode(parseSvg(source), true)

  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  // Page styles must not reach the artwork: a body hidden while the page loads would hide every shape.
  pinStyles(host, {
    all: 'initial',
    position: 'fixed',
    left: '-10000px',
    top: '-10000px',
    width: '64px',
    height: '64px',
    overflow: 'hidden',
    visibility: 'visible',
    opacity: '0',
    'pointer-events': 'none',
    contain: 'strict',
    color: options.color,
  })
  const shadow = host.attachShadow({ mode: 'open' })
  ;(document.body ?? document.documentElement).appendChild(host)

  try {
    scopeRootRules(root)
    shadow.appendChild(root)
    let box = readViewBox(root)
    // Percentages must resolve against the artwork's box, not the size of our host.
    if (box) root.setAttribute('viewBox', box.join(' '))
    inlineUses(root)
    if (!box) {
      const bb = (root as SVGGraphicsElement).getBBox?.()
      box = bb && bb.width > 0 && bb.height > 0 ? [bb.x, bb.y, bb.width, bb.height] : [0, 0, 100, 100]
    }

    const presentation = readPresentation(root)
    if (options.frame) {
      const framed = composeFrame(root, box, options.frame, options.color)
      root.replaceWith(framed)
      root = framed
      box = [0, 0, 100, 100]
    } else {
      // The padded square below becomes the outer viewBox. Percentages in the
      // artwork must keep resolving against the artwork's own box.
      const outer = createOuter(document, options.color)
      outer.appendChild(nestArtwork(root, box, box))
      root.replaceWith(outer)
      root = outer
    }
    // The nested artwork is the last thing either branch adds.
    if (root.lastElementChild) restorePresentation(root.lastElementChild, presentation)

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
          ? defaults.autoOutline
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
    pinStyles(root, { width: `${size}px`, height: `${size}px` })
    root.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    root.removeAttribute('x')
    root.removeAttribute('y')

    const outlinePx = outline * size
    return {
      roles: buildPass(root, infos, 'roles', outlinePx),
      slotsA: buildPass(root, infos, 'slotsA', outlinePx),
      slotsB: buildPass(root, infos, 'slotsB', outlinePx),
      albedo: buildPass(root, infos, 'albedo', outlinePx, options.strokeColors),
      mode,
      outline,
    }
  } finally {
    host.remove()
  }
}
