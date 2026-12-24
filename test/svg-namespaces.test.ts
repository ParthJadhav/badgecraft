import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { prepareSvg } from '../src/svg/prepare'

const SVG = 'http://www.w3.org/2000/svg'
const XMLNS = 'http://www.w3.org/2000/xmlns/'
const XML = 'http://www.w3.org/XML/1998/namespace'
const INKSCAPE = 'http://www.inkscape.org/namespaces/inkscape'
const SODIPODI = 'http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd'

type FakeAttr = { namespaceURI: string | null; name: string; localName: string; value: string }

/**
 * The parts of an SVG element that preparation touches; Vitest runs without a DOM.
 * As in browsers, setAttribute() stores a prefixed name without any namespace.
 */
class FakeElement {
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
function el(localName: string, attributes: Record<string, string> = {}, ...children: FakeElement[]) {
  const element = new FakeElement(localName)
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttributeNS(name.includes(':') ? namespaces[name.split(':')[0]] : null, name, value)
  }
  for (const child of children) element.appendChild(child)
  return element
}

let artwork: FakeElement
let serialized: FakeElement[]

beforeEach(() => {
  serialized = []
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
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const rect = (attributes = {}) => el('rect', { width: '20', height: '20', ...attributes })
const viewBox = '0 0 20 20'
const cases: [string, () => FakeElement, string, Record<string, string>][] = [
  [
    'the root',
    () => el('svg', {
      'xmlns:inkscape': INKSCAPE, 'xmlns:sodipodi': SODIPODI, viewBox,
      'inkscape:version': '1.4', 'sodipodi:docname': 'logo.svg', 'xml:space': 'preserve',
    }, rect()),
    'svg',
    { 'inkscape:version': INKSCAPE, 'sodipodi:docname': SODIPODI, 'xml:space': XML },
  ],
  [
    '<use>',
    () => el('svg', { viewBox }, el('defs', {}, rect({ id: 's' })), el('use', { href: '#s', 'inkscape:label': 'Bar', 'xml:lang': 'en' })),
    'g',
    { 'inkscape:label': INKSCAPE, 'xml:lang': XML },
  ],
  [
    '<symbol>',
    () => el('svg', { viewBox }, el('symbol', { id: 's', viewBox, 'inkscape:label': 'Bar', 'xml:lang': 'en' }, rect()), el('use', { href: '#s' })),
    'svg',
    { 'inkscape:label': INKSCAPE, 'xml:lang': XML },
  ],
]
const frame = { path: 'M0 0H100V100H0Z', material: 'metal' as const, innerRing: 0.02, padding: 0.1 }

// A prefixed attribute without its namespace serializes with an undeclared
// prefix, and the browser then refuses to load the render pass as an image.
it.each(cases.flatMap(([name, ...rest]) => [
  [name, 'without a frame', null, ...rest] as const,
  [name, 'with a frame', frame, ...rest] as const,
]))('keeps the namespaces of prefixed attributes on %s %s', (_name, _framed, framed, build, copiedTo, expected) => {
  artwork = build()
  prepareSvg('<svg/>', { mode: 'auto', color: '#fff', frame: framed, outline: 'auto' }, 96)

  expect(serialized).toHaveLength(4)
  for (const pass of serialized) {
    const copies = pass.querySelectorAll(copiedTo).map((copy) =>
      Object.fromEntries(copy.attributes.filter((attr) => attr.name.includes(':')).map((attr) => [attr.name, attr.namespaceURI])))
    expect(copies).toContainEqual(expected)
  }
})
