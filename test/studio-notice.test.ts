import { Children, isValidElement, type ReactElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Inspector } from '../playground/site/studio/Inspector'
import { defaultState, STORAGE_KEY, type StudioState } from '../playground/site/studio/model'
import { Stage } from '../playground/site/studio/Stage'
import { Studio } from '../playground/site/studio/Studio'

vi.mock('../src/bake/client', () => ({ bakeAsync: vi.fn() }))

// Keep state across renders without a DOM. The browser suite covers effects and timers.
const hooks = vi.hoisted(() => ({ state: [] as unknown[], cursor: 0, changed: false }))
vi.mock('react', async importOriginal => {
  const slot = (create: () => unknown) => {
    const index = hooks.cursor++
    if (index >= hooks.state.length) hooks.state.push(create())
    const set = (value: unknown) => {
      if (Object.is(hooks.state[index], value)) return
      hooks.state[index] = value
      hooks.changed = true
    }
    return { index, set }
  }
  return {
    ...await importOriginal<typeof import('react')>(),
    useState(initial: unknown) {
      const { index, set } = slot(() => typeof initial === 'function' ? initial() : initial)
      return [hooks.state[index], (value: unknown) => set(typeof value === 'function' ? value(hooks.state[index]) : value)]
    },
    useReducer(reduce: (state: unknown, action: unknown) => unknown, initial: unknown, init: (value: unknown) => unknown) {
      const { index, set } = slot(() => init(initial))
      return [hooks.state[index], (action: unknown) => set(reduce(hooks.state[index], action))]
    },
    useRef: (current: unknown) => ({ current }),
    useMemo: (compute: () => unknown) => compute(),
    useCallback: (callback: unknown) => callback,
    useEffect: () => {},
  }
})

type Element = ReactElement<Record<string, any>>

const library = { google: '<svg><path id="google"/></svg>' }
const draft: StudioState = { ...defaultState(), artwork: 'custom', custom: '<svg><path id="mine"/></svg>', customName: 'mine.svg', metal: 'silver' }
const welcome = 'Welcome back. Your last draft is restored.'
const resetText = 'Reset to the starting badge.'

/** Every element Studio returns, once updates made while rendering have settled. */
function render(): Element[] {
  let tree: ReactNode
  let passes = 0
  do {
    if (++passes > 10) throw new Error('Studio never settles')
    hooks.cursor = 0
    hooks.changed = false
    tree = Studio({ library } as unknown as Parameters<typeof Studio>[0])
  } while (hooks.changed)
  const elements: Element[] = []
  const walk = (node: ReactNode) => Children.forEach(node, child => {
    if (!isValidElement(child)) return
    elements.push(child as Element)
    walk((child as Element).props.children)
  })
  walk(tree)
  return elements
}

const find = (matches: (element: Element) => boolean) => render().find(matches)
const badge = () => find(({ type }) => type === Inspector)!.props.state as StudioState
const notice = () => {
  const elements = render()
  const toast = elements.find(({ props }) => props.className === 'toast')
  return toast && {
    text: elements[elements.indexOf(toast) + 1].props.children as string,
    undo: elements.find(({ props }) => props.className === 'toast-action')?.props.onClick as (() => void) | undefined,
  }
}
const reset = () => find(({ props }) => props.className?.includes('topbar-reset'))!.props.onClick()
const toolbar = (label: 'Undo' | 'Redo') => find(({ props }) => props['aria-label'] === label)!.props.onClick()
const chooseMetal = (metal: StudioState['metal']) => find(({ type }) => type === Inspector)!.props.edit({ metal }, 'metal')

beforeEach(() => {
  hooks.state.length = 0
  vi.stubGlobal('location', { search: '', pathname: '/studio.html' })
  vi.stubGlobal('localStorage', { getItem: (key: string) => key === STORAGE_KEY ? JSON.stringify(draft) : null })
  vi.stubGlobal('DOMParser', class {
    parseFromString() {
      return { querySelector: () => null, documentElement: { localName: 'svg', namespaceURI: 'http://www.w3.org/2000/svg' } }
    }
  })
})
afterEach(() => vi.unstubAllGlobals())

it('restores the badge from the reset notice', () => {
  reset()
  expect(badge()).toEqual(defaultState())
  expect(notice()?.text).toBe(resetText)

  notice()!.undo!()
  expect(badge()).toEqual(draft)
  expect(notice()).toBeUndefined()
})

it('withdraws the reset notice once a newer change would be undone instead', () => {
  reset()
  chooseMetal('copper')
  expect(badge().metal).toBe('copper')
  expect(notice()).toBeUndefined()

  // Undoing back to the reset doesn't revive it, and the toolbar still reaches the original badge.
  toolbar('Undo')
  expect(badge()).toEqual(defaultState())
  expect(notice()).toBeUndefined()
  toolbar('Undo')
  expect(badge()).toEqual(draft)
})

it('withdraws the reset notice when the reset is undone elsewhere', () => {
  reset()
  toolbar('Undo')
  expect(badge()).toEqual(draft)
  expect(notice()).toBeUndefined()
  toolbar('Redo')
  expect(badge()).toEqual(defaultState())
  expect(notice()).toBeUndefined()
})

it('offers undo again for a second reset', () => {
  reset()
  chooseMetal('copper')
  reset()
  expect(notice()?.text).toBe(resetText)
  notice()!.undo!()
  expect(badge()).toEqual({ ...defaultState(), metal: 'copper' })
})

it('keeps the reset notice after an error that changes nothing', () => {
  reset()
  find(({ type }) => type === Stage)!.props.onRenderError('Could not draw this badge.')
  expect(find(({ type }) => type === Inspector)!.props.error).toBe('Could not draw this badge.')
  expect(notice()?.text).toBe(resetText)
  notice()!.undo!()
  expect(badge()).toEqual(draft)
})

it('leaves ordinary notices in place while editing', () => {
  expect(notice()).toEqual({ text: welcome, undo: undefined })
  chooseMetal('copper')
  expect(notice()?.text).toBe(welcome)
})
