import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Studio } from '../playground/site/studio/Studio'
import { createHistory, historyReducer } from '../playground/site/studio/history'
import { defaultState } from '../playground/site/studio/model'

const library = { apple: '<svg><path/></svg>', google: '<svg><circle/></svg>' }
const reduce = historyReducer(library)
const recipe = defaultState('apple')

beforeEach(() => {
  vi.stubGlobal('DOMParser', class {
    parseFromString(source: string) {
      return { querySelector: () => source.endsWith('</svg>') ? null : {}, documentElement: { localName: 'svg', namespaceURI: source.match(/xmlns="([^"]+)"/)?.[1] } }
    }
  })
})

afterEach(() => vi.unstubAllGlobals())

it('shows a gallery recipe as a preview instead of claiming it was saved', () => {
  vi.stubGlobal('location', { search: '?sample=apple' })
  const html = renderToStaticMarkup(createElement(Studio, { library }))
  expect(html).not.toContain('Saved on this device')
  expect(html).toContain('Preview · Edit to save')
})

it('keeps gallery autosave off through rejected imports, invalid SVG and undo', () => {
  let history = createHistory(recipe, library)
  expect(history).toMatchObject({ hasEdited: false, committed: recipe })
  history = reduce(history, { type: 'reject', error: 'Choose an .svg file.' })
  expect(history.hasEdited).toBe(false)
  history = reduce(history, { type: 'edit', key: 'custom', at: 0, patch: { artwork: 'custom', custom: '<svg><broken>' } })
  expect(history).toMatchObject({ hasEdited: false, committed: recipe })
  history = reduce(history, { type: 'undo' })
  expect(history).toMatchObject({ hasEdited: false, error: null, committed: recipe })
})

it('keeps a gallery preview uncommitted when an import has the wrong SVG namespace', () => {
  const custom = '<svg xmlns="urn:wrong"><circle r="5"/></svg>'
  const history = reduce(createHistory(recipe, library), { type: 'edit', key: 'import', at: 0, patch: { artwork: 'custom', custom } })
  expect(history).toMatchObject({ hasEdited: false, committed: recipe, error: expect.stringContaining('could not be read') })
})

it('enables autosave when Reset matches the Google gallery preview', () => {
  const preview = createHistory(defaultState('google'), library)
  const reset = reduce(preview, { type: 'replace', state: defaultState() })
  expect(reset).toMatchObject({ hasEdited: true, committed: defaultState(), error: null })
})

it('keeps Reset eligible to save after malformed input when the restored draft was invalid', () => {
  const custom = '<svg xmlns="urn:wrong"><circle r="5"/></svg>'
  let history = createHistory({ ...defaultState(), artwork: 'custom', custom }, library)
  expect(history).toMatchObject({ hasEdited: false, committed: defaultState(), error: expect.any(String) })
  history = reduce(history, { type: 'replace', state: defaultState() })
  history = reduce(history, { type: 'edit', key: 'custom', at: 0, patch: { artwork: 'custom', custom: '<svg><broken>' } })
  expect(history).toMatchObject({ hasEdited: true, committed: defaultState(), error: expect.any(String) })
})

it('enables gallery autosave on the first real change and keeps it on across history navigation', () => {
  let history = createHistory(recipe, library)
  history = reduce(history, { type: 'edit', key: 'metal', at: 0, patch: { metal: recipe.metal } })
  expect(history.hasEdited).toBe(false)
  history = reduce(history, { type: 'edit', key: 'metal', at: 1, patch: { metal: 'copper' } })
  expect(history).toMatchObject({ hasEdited: true, committed: { metal: 'copper' } })
  history = reduce(history, { type: 'undo' })
  expect(history).toMatchObject({ hasEdited: true, committed: recipe })
  history = reduce(history, { type: 'redo' })
  expect(history).toMatchObject({ hasEdited: true, committed: { metal: 'copper' } })
  history = reduce(history, { type: 'replace', state: defaultState() })
  expect(history).toMatchObject({ hasEdited: true, committed: defaultState() })
})
