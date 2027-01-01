import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHistory, historyReducer, type History } from '../playground/site/studio/history'
import { defaultState, solidGlassPatch, MAX_SVG_BYTES, SVG_TOO_LARGE, validateSvg, type StudioState } from '../playground/site/studio/model'

// The model imports the package entry; stand in for the client so no built worker is needed.
vi.mock('../src/bake/client', () => ({ bakeAsync: vi.fn() }))

afterEach(() => vi.unstubAllGlobals())

it('validates SVG copied from HTML with its missing namespaces declared', () => {
  const parsed: string[] = []
  vi.stubGlobal('DOMParser', class {
    parseFromString(source: string) {
      parsed.push(source)
      return { querySelector: () => null, documentElement: { localName: 'svg', namespaceURI: 'http://www.w3.org/2000/svg' } }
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

  const prefixed = '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><svg:circle cx="5" cy="5" r="4"/></svg:svg>'
  expect(validateSvg(prefixed)).toBeNull()
  expect(parsed[2]).toBe(prefixed)
})

describe('Studio edits', () => {
  const library = { google: '<svg><path id="google"/></svg>' }
  const reduce = historyReducer(library)
  const edit = (history: History, patch: Partial<StudioState>) => reduce(history, { type: 'edit', patch, key: Object.keys(patch)[0], at: 0 })
  const open = (custom: string) => createHistory({ ...defaultState(), artwork: 'custom', custom }, library)
  let parsed: string[]

  beforeEach(() => {
    parsed = []
    vi.stubGlobal('DOMParser', class {
      parseFromString(source: string) {
        parsed.push(source)
        return { querySelector: () => source.endsWith('</svg>') ? null : {}, documentElement: { localName: 'svg', namespaceURI: 'http://www.w3.org/2000/svg' } }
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

  it('reuses both validations when undoing and redoing an example selection', () => {
    const custom = '<svg><path id="upload"/></svg>'
    let history = edit(open(custom), { artwork: 'google' })
    history = reduce(history, { type: 'undo' })
    expect(history).toMatchObject({ error: null, committed: { artwork: 'custom', custom } })
    history = reduce(history, { type: 'redo' })
    expect(history).toMatchObject({ error: null, committed: { artwork: 'google' } })
    expect(parsed).toHaveLength(2)
  })

  it('restores a draft error on Undo and validates the next custom source', () => {
    let history = open('<svg><broken>')
    expect(history.error).toContain('could not be read')
    expect(history.committed.artwork).toBe('google')
    history = edit(history, { artwork: 'google' })
    history = reduce(history, { type: 'undo' })
    expect(history.error).toContain('could not be read')
    expect(history.committed.artwork).toBe('google')
    expect(parsed).toHaveLength(2)
    history = edit(history, { custom: '<svg></svg>' })
    expect(history.error).toBeNull()
    expect(parsed).toHaveLength(3)
  })

  it('checks the current library when redoing a changed or missing example', () => {
    const upload = open('<svg><path id="mine"/></svg>')
    const history = reduce(edit(upload, { artwork: 'google' }), { type: 'undo' })
    const redo = { type: 'redo' } as const
    expect(historyReducer({})(history, redo).error).toContain('could not be loaded')
    const changed = historyReducer({ google: '<svg><broken>' })(history, redo)
    expect(changed.error).toContain('could not be read')
    expect(changed.committed).toBe(upload.present)
    expect(reduce(history, redo).error).toBeNull()
  })

  it('checks hidden custom text on first selection and after replacing it', () => {
    const draft = { ...defaultState(), custom: 'x'.repeat(MAX_SVG_BYTES + 1) }
    let history = createHistory(draft, library)
    expect(history.error).toBeNull()
    history = edit(history, { artwork: 'custom' })
    expect(history.error).toBe(SVG_TOO_LARGE)
    history = reduce(history, { type: 'replace', state: { ...draft, custom: '<svg></svg>' } })
    expect(edit(history, { artwork: 'custom' }).error).toBeNull()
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
