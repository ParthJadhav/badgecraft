import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHistory, historyReducer, type History } from '../playground/site/studio/history'
import { defaultState, solidGlassPatch, validateSvg, type StudioState } from '../playground/site/studio/model'

// The model imports the package entry; stand in for the client so no built worker is needed.
vi.mock('../src/bake/client', () => ({ bakeAsync: vi.fn() }))

afterEach(() => vi.unstubAllGlobals())

it('validates SVG copied from HTML with its missing namespaces declared', () => {
  const parsed: string[] = []
  vi.stubGlobal('DOMParser', class {
    parseFromString(source: string) {
      parsed.push(source)
      return { querySelector: () => null, documentElement: { localName: 'svg' } }
    }
  })
  const body = '<defs><circle id="a" cx="5" cy="5" r="4"/></defs><use xlink:href="#a"/></svg>'
  expect(validateSvg(` <svg viewBox="0 0 10 10">${body}\n`)).toBeNull()
  expect(parsed[0].match(/ xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g)).toHaveLength(1)
  expect(parsed[0].match(/ xmlns:xlink="http:\/\/www\.w3\.org\/1999\/xlink"/g)).toHaveLength(1)
  expect(parsed[0].endsWith(` viewBox="0 0 10 10">${body}`)).toBe(true)

  const declared = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10">${body}`
  expect(validateSvg(declared)).toBeNull()
  expect(parsed[1]).toBe(declared)
})

describe('Studio edits', () => {
  const reduce = historyReducer({})
  const edit = (history: History, patch: Partial<StudioState>) => reduce(history, { type: 'edit', patch, key: Object.keys(patch)[0], at: 0 })
  const open = (custom: string) => createHistory({ ...defaultState(), artwork: 'custom', custom }, {})
  let parsed: string[]

  beforeEach(() => {
    parsed = []
    vi.stubGlobal('DOMParser', class {
      parseFromString(source: string) {
        parsed.push(source)
        return { querySelector: () => source.endsWith('</svg>') ? null : {}, documentElement: { localName: 'svg' } }
      }
    })
  })

  it('parses artwork once across edits that leave it alone', () => {
    let history = open('<svg><path id="once"/></svg>')
    history = edit(history, { exposure: 1.1 })
    history = edit(history, { exposure: 1.2 })
    expect(history).toMatchObject({ error: null, committed: { exposure: 1.2 } })
    expect(parsed).toHaveLength(1)
  })

  it('parses changed artwork again', () => {
    const history = edit(open('<svg><path id="before"/></svg>'), { custom: '<svg><path id="after"/></svg>' })
    expect(history.error).toBeNull()
    expect(parsed).toHaveLength(2)
    expect(parsed[1]).toContain('id="after"')
  })

  it('refits solid glass after currentColor and artwork edits, including after undo', () => {
    const source = '<svg><path fill="currentColor"/></svg>'
    let history = edit(open(source), { color: '#000000' })
    history = edit(history, solidGlassPatch(history.present, source))
    expect(history.present.metalColor).toBe('#4a7dff')
    history = edit(history, { color: '#ff0000' })
    expect(history.present.metalUseSvgColor).toBe(true)
    history = edit(history, { custom: '<svg><path fill="black"/></svg>' })
    expect(history.present.metalColor).toBe('#4a7dff')
    history = reduce(history, { type: 'undo' })
    history = edit(history, { frame: 'circle' })
    expect(history.committed).toMatchObject({ custom: source, metalUseSvgColor: true, baseRoughness: 0.3 })
  })

  it('reports the right error through invalid artwork, a fix and undo', () => {
    const unreadable = expect.stringContaining('could not be read')
    let history = edit(open('<svg><path id="start"/></svg>'), { custom: '<svg><path' })
    expect(history.error).toEqual(unreadable)
    history = edit(history, { exposure: 1.1 })
    expect(history.error).toEqual(unreadable)
    history = edit(history, { custom: '<svg><path id="fixed"/></svg>' })
    expect(history.error).toBeNull()
    history = reduce(history, { type: 'undo' })
    expect(history.error).toEqual(unreadable)
    expect(history.committed.custom).toContain('id="fixed"')
  })

  it('clears a rejected import or render on the next edit', () => {
    const rejected = reduce(open('<svg><path id="rejected"/></svg>'), { type: 'reject', error: 'Render failed' })
    expect(rejected.error).toBe('Render failed')
    expect(edit(rejected, { exposure: 1.1 }).error).toBeNull()
  })
})
