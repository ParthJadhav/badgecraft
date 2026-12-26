import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BadgecraftElement } from '../src/element'
import type { BadgeOptions } from '../src/types'

const created = vi.hoisted(() => [] as { options: BadgeOptions }[])
vi.mock('../src/badge', () => ({
  Badgecraft: class {
    ready = new Promise<void>(() => {})
    constructor(_host: unknown, public options: BadgeOptions) {
      created.push(this)
    }
    setOptions(options: BadgeOptions) {
      this.options = options
    }
    destroy() {}
  },
}))

/** The parts of HTMLElement the custom element touches; Vitest runs without a DOM. */
class FakeHTMLElement extends EventTarget {
  isConnected = true
  private attrs = new Map<string, string>()
  attachShadow() {
    return { append: () => {} }
  }
  getAttribute(name: string) {
    return this.attrs.get(name) ?? null
  }
  hasAttribute(name: string) {
    return this.attrs.has(name)
  }
  setAttribute(name: string, value: string) {
    this.attrs.set(name, value)
  }
  querySelector() {
    return null
  }
}

const failure = new Error('Could not load /typo.svg')
let log: ReturnType<typeof vi.spyOn>
let Element: new () => BadgecraftElement & { connectedCallback(): void }

beforeAll(async () => {
  const registry = new Map<string, unknown>()
  vi.stubGlobal('HTMLElement', FakeHTMLElement)
  vi.stubGlobal('document', { createElement: () => ({ setAttribute: () => {} }) })
  vi.stubGlobal('MutationObserver', class {
    observe() {}
    takeRecords() { return [] }
    disconnect() {}
  })
  vi.stubGlobal('customElements', {
    get: (name: string) => registry.get(name),
    define: (name: string, ctor: unknown) => registry.set(name, ctor),
  })
  await import('../src/element')
  Element = registry.get('badge-craft') as typeof Element
})
afterAll(() => {
  vi.unstubAllGlobals()
})

beforeEach(() => {
  created.length = 0
  log = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

function connect() {
  const element = new Element()
  element.setAttribute('src', '/typo.svg')
  element.connectedCallback()
  return element
}

describe('custom element error reporting', () => {
  it('logs the error when nothing listens', () => {
    connect()
    created[0].options.onError!(failure)
    expect(log.mock.calls).toEqual([[failure]])
  })

  it('still logs when a listener only observes the event', () => {
    const listener = vi.fn()
    connect().addEventListener('error', listener)
    created[0].options.onError!(failure)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener.mock.calls[0][0].detail).toBe(failure)
    expect(log.mock.calls).toEqual([[failure]])
  })

  it('does not log when a listener calls preventDefault()', () => {
    connect().addEventListener('error', (event) => event.preventDefault())
    created[0].options.onError!(failure)
    expect(log).not.toHaveBeenCalled()
  })

  it('leaves the error to options.onError, after the event', () => {
    const order: string[] = []
    const onError = vi.fn(() => order.push('callback'))
    const element = connect()
    element.addEventListener('error', () => order.push('event'))
    element.options = { onError }
    created[0].options.onError!(failure)
    expect(onError.mock.calls).toEqual([[failure]])
    expect(order).toEqual(['event', 'callback'])
    expect(log).not.toHaveBeenCalled()
  })
})
