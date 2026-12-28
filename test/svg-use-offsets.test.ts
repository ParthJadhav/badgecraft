import { afterEach, expect, it, vi } from 'vitest'
import { prepareSvg } from '../src/svg/prepare'
import { el, stubSvgDom, type FakeElement } from './fixtures/fake-svg'

afterEach(() => {
  vi.unstubAllGlobals()
})

const shape = () => el('defs', {}, el('rect', { id: 's', width: '20', height: '20' }))
const use = (attributes: Record<string, string>) => el('use', { href: '#s', ...attributes })
const square = { viewBox: '0 0 100 100' }
const cases: [string, () => FakeElement, string[]][] = [
  ['a percentage x', () => el('svg', square, shape(), use({ x: '50%' })), ['translate(50 0)']],
  ['a percentage y in a wide, offset viewBox', () => el('svg', { viewBox: '-20 10 200 80' }, shape(), use({ y: '25%' })), ['translate(0 20)']],
  ['pixels', () => el('svg', square, shape(), use({ x: '30px', y: '-12.5px' })), ['translate(30 -12.5)']],
  ['physical units', () => el('svg', square, shape(), use({ x: '.5in' })), ['translate(48 0)']],
  ['plain numbers', () => el('svg', square, shape(), use({ x: '30.1', y: '-4' })), ['translate(30.1 -4)']],
  ['no offset', () => el('svg', square, shape(), use({})), ['translate(0 0)']],
  [
    'a percentage after its own transform',
    () => el('svg', square, shape(), use({ x: '50%', transform: 'rotate(45)' })),
    ['rotate(45) translate(50 0)'],
  ],
  [
    'a percentage inside a symbol with its own viewBox',
    () => el('svg', square, shape(), el('symbol', { id: 'i', viewBox: '0 0 40 20' }, use({ x: '50%', y: '50%' })), el('use', { href: '#i', x: '10%' })),
    ['translate(10 0)', 'translate(20 10)'],
  ],
  [
    'a percentage with a width and height but no viewBox',
    () => el('svg', { width: '200', height: '100' }, shape(), use({ x: '50%', y: '50%' })),
    ['translate(100 50)'],
  ],
  // Browsers never draw what is inside a <use>, and expanding the outer one detaches it.
  [
    'a percentage on a <use> around another one',
    () => el('svg', square, shape(), el('use', { href: '#s', x: '10%' }, use({ x: '50%' }))),
    ['translate(10 0)'],
  ],
  [
    'a percentage next to a <use> with a missing target around another one',
    () => el('svg', square, shape(), el('use', { href: '#missing' }, use({ x: '50%' })), use({ x: '20%' })),
    ['translate(20 0)'],
  ],
]
const frame = { path: 'M0 0H100V100H0Z', material: 'metal' as const, innerRing: 0.02, padding: 0.1 }

// A percentage or unit is invalid inside transform="translate()", and the
// browser then drops the whole transform and leaves the copy where it was.
it.each(cases.flatMap(([name, ...rest]) => [
  [name, 'without a frame', null, ...rest] as const,
  [name, 'with a frame', frame, ...rest] as const,
]))('moves a <use> copy by %s %s', (_name, _framed, framed, build, expected) => {
  const { serialized } = stubSvgDom(build())
  prepareSvg('<svg/>', { mode: 'auto', color: '#fff', frame: framed, outline: 'auto' }, 96)

  expect(serialized).toHaveLength(4)
  for (const pass of serialized) {
    expect(pass.querySelectorAll('g').map((copy) => copy.getAttribute('transform'))).toEqual(expected)
  }
})
