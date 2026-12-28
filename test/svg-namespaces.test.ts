import { afterEach, expect, it, vi } from 'vitest'
import { prepareSvg } from '../src/svg/prepare'
import { el, INKSCAPE, SODIPODI, stubSvgDom, XML, type FakeElement } from './fixtures/fake-svg'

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
  const { serialized } = stubSvgDom(build())
  prepareSvg('<svg/>', { mode: 'auto', color: '#fff', frame: framed, outline: 'auto' }, 96)

  expect(serialized).toHaveLength(4)
  for (const pass of serialized) {
    const copies = pass.querySelectorAll(copiedTo).map((copy) =>
      Object.fromEntries(copy.attributes.filter((attr) => attr.name.includes(':')).map((attr) => [attr.name, attr.namespaceURI])))
    expect(copies).toContainEqual(expected)
  }
})
