import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, h, nextTick, shallowRef, type ComponentPublicInstance } from 'vue'
import type { BadgeOptions } from '../src/types'
import { Badgecraft } from '../src/vue'

const created = vi.hoisted(() => [] as { options: BadgeOptions }[])
vi.mock('../src/badge', () => ({
  Badgecraft: class {
    constructor(_host: unknown, public options: BadgeOptions) {
      created.push(this)
    }
    setOptions(options: BadgeOptions) {
      this.options = options
    }
    destroy() {}
  },
}))

// Vitest runs without a DOM, so render into plain objects.
const { render } = createRenderer<object, object>({
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  insert: () => {},
  remove: () => {},
  patchProp: () => {},
  setText: () => {},
  setElementText: () => {},
  parentNode: () => null,
  nextSibling: () => null,
})

const failure = new Error('Could not load /typo.svg')
let log: ReturnType<typeof vi.spyOn>

function mount(listeners: Record<string, unknown> = {}) {
  render(h(Badgecraft, { svg: '/typo.svg', ...listeners }), {})
  return created[0]
}

beforeEach(() => {
  created.length = 0
  log = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('Vue error reporting', () => {
  it('logs the error when nothing listens', () => {
    mount().options.onError!(failure)
    expect(log.mock.calls).toEqual([[failure]])
  })

  it.each(['onError', 'onErrorOnce'])('leaves the error to an %s listener', (name) => {
    const listener = vi.fn()
    mount({ [name]: listener }).options.onError!(failure)
    expect(listener.mock.calls).toEqual([[failure]])
    expect(log).not.toHaveBeenCalled()
  })

  it.each([
    ['onError', []],
    ['onErrorOnce', []],
    ['onError', [[]]],
  ])('logs the error when %s is %j and holds no callback', (name, handlers) => {
    mount({ [name]: handlers }).options.onError!(failure)
    expect(log.mock.calls).toEqual([[failure]])
  })

  it.each(['onError', 'onErrorOnce'])('leaves the error to callbacks in an %s array', (name) => {
    const listener = vi.fn()
    mount({ [name]: [[listener]] }).options.onError!(failure)
    expect(listener.mock.calls).toEqual([[failure]])
    expect(log).not.toHaveBeenCalled()
  })

  it('logs later errors once an onErrorOnce listener has fired', () => {
    const listener = vi.fn()
    const later = new Error('Could not load /missing.svg')
    const badge = mount({ onErrorOnce: listener })
    badge.options.onError!(failure)
    expect(log).not.toHaveBeenCalled()
    badge.options.onError!(later)
    expect(listener.mock.calls).toEqual([[failure]])
    expect(log.mock.calls).toEqual([[later]])
  })

  it('logs the error when a manual $emit already used up the onErrorOnce listener', () => {
    const listener = vi.fn()
    const manual = new Error('test')
    const component = shallowRef<ComponentPublicInstance>()
    const props = { svg: '/typo.svg', onErrorOnce: listener, ref: component }
    render(h(() => h(Badgecraft, props)), {})
    const badge = created[0]
    component.value!.$emit('error', manual)
    badge.options.onError!(failure)
    expect(listener.mock.calls).toEqual([[manual]])
    expect(log.mock.calls).toEqual([[failure]])
  })

  it('follows listeners added and removed after mount', async () => {
    const listener = vi.fn()
    const current = shallowRef<typeof listener>()
    render(h(() => h(Badgecraft, { svg: '/typo.svg', onError: current.value })), {})
    const badge = created[0]

    current.value = listener
    await nextTick()
    badge.options.onError!(failure)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(log).not.toHaveBeenCalled()

    current.value = undefined
    await nextTick()
    badge.options.onError!(failure)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(log.mock.calls).toEqual([[failure]])
  })
})
