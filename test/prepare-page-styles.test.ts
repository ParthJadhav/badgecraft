import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prepareSvg } from '../src/svg/prepare'

interface Declaration {
  name: string
  value: string
  important: boolean
}

/** The parts of an inline style the helper element uses; Vitest runs without a DOM. */
class FakeStyle {
  declarations: Declaration[] = []
  set cssText(text: string) {
    this.declarations = []
    for (const [, name, value, priority] of text.matchAll(/([\w-]+)\s*:\s*([^;!]+?)\s*(?:!\s*(important)\s*)?(?:;|$)/g)) {
      this.setProperty(name, value, priority)
    }
  }
  set color(value: string) {
    this.setProperty('color', value)
  }
  setProperty(name: string, value: string, priority = '') {
    this.declarations.push({ name, value, important: priority === 'important' })
  }
}

type Styles = Record<string, string>
interface Page {
  /** Set on <body>, so inherited by everything in it. */
  body?: Styles
  /** Set with "body > * { … !important }", so applied to the helper element itself. */
  children?: Styles
}

const initial: Styles = { visibility: 'visible', fill: 'rgb(0, 0, 0)', stroke: 'none', color: 'canvastext' }

const joined = new Error('artwork joined the page')
let host: { style: FakeStyle }
let attached: boolean

beforeEach(() => {
  attached = false
  const artwork = {
    localName: 'svg',
    namespaceURI: 'http://www.w3.org/2000/svg',
    attributes: [],
    setAttribute: () => {},
    querySelectorAll: () => [],
    getElementsByTagNameNS: () => [],
  }
  vi.stubGlobal('DOMParser', class {
    parseFromString() {
      return { documentElement: artwork, getElementsByTagName: () => [] }
    }
  })
  vi.stubGlobal('document', {
    importNode: (node: unknown) => node,
    createElement: () => {
      const el = {
        style: new FakeStyle(),
        setAttribute: () => {},
        remove: () => {},
        // The artwork takes its inherited styles from here on, so stop once it is added.
        attachShadow: () => ({ appendChild: () => { throw joined } }),
      }
      host = el
      return el
    },
    body: { appendChild: (el: unknown) => { attached = el === host } },
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

/** The value artwork inside the helper element inherits on this page, by the order of the CSS cascade. */
function inherited(name: string, page: Page): string {
  const options = { mode: 'auto', color: '#e33', frame: null, outline: 'auto' } as const
  expect(() => prepareSvg('<svg/>', options, 64)).toThrow(joined)
  expect(attached).toBe(true)
  const inline = (important: boolean) =>
    host.style.declarations.filter((d) => d.important === important && (d.name === name || d.name === 'all')).map((d) => d.value)
  const values = [initial[name], page.body?.[name], ...inline(false), page.children?.[name], ...inline(true)]
  const value = values.filter((v) => v !== undefined).at(-1)!
  return value === 'initial' ? initial[name] : value
}

describe('page styles during SVG preparation', () => {
  it('keeps artwork visible under a hidden body', () => {
    expect(inherited('visibility', { body: { visibility: 'hidden' } })).toBe('visible')
  })

  it('keeps artwork visible when the page hides every child of the body with !important', () => {
    expect(inherited('visibility', { children: { visibility: 'hidden' } })).toBe('visible')
  })

  it.each(['fill', 'stroke'])('does not pass the page %s on to artwork', (name) => {
    expect(inherited(name, { body: { [name]: '#36c' } })).toBe(initial[name])
    expect(inherited(name, { children: { [name]: '#36c' } })).toBe(initial[name])
  })

  it('still resolves currentColor to the badge color', () => {
    expect(inherited('color', { body: { color: '#36c' } })).toBe('#e33')
    expect(inherited('color', { children: { color: '#36c' } })).toBe('#e33')
  })
})
