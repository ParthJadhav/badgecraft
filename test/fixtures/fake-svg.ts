import { vi } from 'vitest'

const SVG = 'http://www.w3.org/2000/svg'
const XMLNS = 'http://www.w3.org/2000/xmlns/'
export const XML = 'http://www.w3.org/XML/1998/namespace'
export const INKSCAPE = 'http://www.inkscape.org/namespaces/inkscape'
export const SODIPODI = 'http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd'

type FakeAttr = { namespaceURI: string | null; name: string; localName: string; value: string }

/**
 * The parts of an SVG element that preparation touches; Vitest runs without a DOM.
 * As in browsers, setAttribute() stores a prefixed name without any namespace.
 */
export class FakeElement {
  namespaceURI = SVG
  attributes: FakeAttr[] = []
  childNodes: FakeElement[] = []
  parentNode: FakeElement | null = null
  style = { setProperty() {} }
  textContent = ''
  constructor(public localName: string) {}

  get id() { return this.getAttribute('id') ?? '' }
  get ownerDocument() { return document }
  get parentElement() { return this.parentNode }
  get firstChild() { return this.childNodes[0] ?? null }
  get isConnected() { return this.closest('body') !== null }

  get x() { return this.length('x') }
  get y() { return this.length('y') }
  get width() { return this.length('width') }
  get height() { return this.length('height') }
  private length(name: 'x' | 'y' | 'width' | 'height') {
    return { baseVal: { value: this.resolveLength(name) } }
  }
  private resolveLength(name: 'x' | 'y' | 'width' | 'height'): number {
    const size = name === 'width' || name === 'height'
    const value = this.getAttribute(name) ?? (size ? '100%' : '0')
    const [, number, unit] = /^([-+.\de]+?)(%|px|in|)$/.exec(value.trim())!
    // Like Chrome, refuse a percentage that has no document to resolve against.
    if (unit === '%' && !this.isConnected) throw new Error('NotSupportedError: Could not resolve relative length.')
    if (unit === '%') return Number(number) / 100 * this.viewportSide(name === 'x' || name === 'width' ? 'width' : 'height')
    return Number(number) * (unit === 'in' ? 96 : 1)
  }
  /** Percentages use the nearest <svg>, by its viewBox if it has one, or the host's 64px. */
  private viewportSide(side: 'width' | 'height'): number {
    const viewport = this.parentNode?.closest('svg')
    if (!viewport) return 64
    const box = viewport.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
    return box ? box[side === 'width' ? 2 : 3] : viewport.resolveLength(side)
  }

  get lastElementChild(): FakeElement | null { return this.childNodes.at(-1) ?? null }

  getAttribute(name: string) { return this.attributes.find((attr) => attr.name === name)?.value ?? null }
  getAttributeNS(namespace: string, localName: string) {
    return this.attributes.find((attr) => attr.namespaceURI === namespace && attr.localName === localName)?.value ?? null
  }
  setAttribute(name: string, value: string) {
    const attr = this.attributes.find((existing) => existing.name === name)
    if (attr) attr.value = value
    else this.attributes.push({ namespaceURI: null, name, localName: name, value })
  }
  setAttributeNS(namespaceURI: string | null, name: string, value: string) {
    this.removeAttribute(name)
    this.attributes.push({ namespaceURI, name, localName: name.split(':').at(-1)!, value })
  }
  removeAttribute(name: string) { this.attributes = this.attributes.filter((attr) => attr.name !== name) }

  remove() {
    if (this.parentNode) this.parentNode.childNodes = this.parentNode.childNodes.filter((child) => child !== this)
    this.parentNode = null
  }
  appendChild(child: FakeElement) {
    child.remove()
    child.parentNode = this
    this.childNodes.push(child)
    return child
  }
  replaceWith(other: FakeElement) {
    const parent = this.parentNode!
    other.remove()
    other.parentNode = parent
    parent.childNodes[parent.childNodes.indexOf(this)] = other
    this.parentNode = null
  }
  cloneNode() {
    const copy = new FakeElement(this.localName)
    copy.attributes = this.attributes.map((attr) => ({ ...attr }))
    for (const child of this.childNodes) copy.appendChild(child.cloneNode())
    return copy
  }
  contains(other: FakeElement): boolean { return other === this || this.childNodes.some((child) => child.contains(other)) }

  /** Comma-separated tag names, "[attribute]" and "*" are all that preparation uses. */
  matches(selectors: string) {
    return selectors.split(',').some((selector) =>
      selector === '*' || selector === this.localName || (selector.startsWith('[') && this.getAttribute(selector.slice(1, -1)) !== null))
  }
  closest(selectors: string): FakeElement | null {
    return this.matches(selectors) ? this : this.parentNode?.closest(selectors) ?? null
  }
  querySelectorAll(selectors: string): FakeElement[] {
    return this.childNodes.flatMap((child) => [...(child.matches(selectors) ? [child] : []), ...child.querySelectorAll(selectors)])
  }
  getElementsByTagNameNS(_namespace: string, localName: string) { return this.querySelectorAll(localName) }
  getElementsByTagName(localName: string) { return this.querySelectorAll(localName) }
  attachShadow() { return this.appendChild(new FakeElement('shadow')) }
}

const namespaces: Record<string, string> = { xmlns: XMLNS, xml: XML, inkscape: INKSCAPE, sodipodi: SODIPODI }

/** Build an element the way an XML parser does, with every prefix resolved. */
export function el(localName: string, attributes: Record<string, string> = {}, ...children: FakeElement[]) {
  const element = new FakeElement(localName)
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttributeNS(name.includes(':') ? namespaces[name.split(':')[0]] : null, name, value)
  }
  for (const child of children) element.appendChild(child)
  return element
}

/**
 * Stub the browser globals that preparation uses. Parsing returns `artwork`,
 * and every serialized render pass is added to `serialized`.
 */
export function stubSvgDom(artwork: FakeElement): { serialized: FakeElement[] } {
  const serialized: FakeElement[] = []
  vi.stubGlobal('document', {
    body: new FakeElement('body'),
    createElement: (name: string) => new FakeElement(name),
    createElementNS: (_namespace: string, name: string) => new FakeElement(name),
    importNode: (node: FakeElement) => node.cloneNode(),
  })
  vi.stubGlobal('DOMParser', class {
    parseFromString() { return { documentElement: artwork, getElementsByTagName: () => [] } }
  })
  vi.stubGlobal('XMLSerializer', class {
    serializeToString(root: FakeElement) { return String(serialized.push(root)) }
  })
  vi.stubGlobal('getComputedStyle', () => ({
    display: 'inline', visibility: 'visible', opacity: '1', fill: 'rgb(238, 51, 51)', fillOpacity: '1', stroke: 'none',
    getPropertyValue: () => '',
  }))
  return { serialized }
}
