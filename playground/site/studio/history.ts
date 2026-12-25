import type { ArtworkLibrary } from '../shared/artwork'
import { defaultState, refitSolidGlass, validateSvg, type StudioState } from './model'

const LIMIT = 80
/** Consecutive edits of one control within this window undo as a single step. */
const COALESCE_MS = 800

export interface History {
  past: StudioState[]
  present: StudioState
  future: StudioState[]
  /** The latest state whose artwork rendered correctly: drives preview, code, and saving. */
  committed: StudioState
  error: string | null
  lastKey: string | null
  lastAt: number
}

export type HistoryAction =
  | { type: 'edit'; patch: Partial<StudioState>; key: string; at: number }
  | { type: 'replace'; state: StudioState }
  | { type: 'reject'; error: string }
  | { type: 'undo' }
  | { type: 'redo' }

export function artworkSource(state: StudioState, library: ArtworkLibrary): string {
  return state.artwork === 'custom' ? state.custom : (library[state.artwork] ?? '')
}

export function createHistory(state: StudioState, library: ArtworkLibrary): History {
  const error = check(state, library)
  // A restored draft that no longer renders still opens, over a working preview.
  return { past: [], present: state, future: [], committed: error ? defaultState() : state, error, lastKey: null, lastAt: 0 }
}

/** The last artwork validated, so edits that leave it alone do not parse it again. */
let validated: { source: string; result: string | null } | null = null

function check(state: StudioState, library: ArtworkLibrary): string | null {
  if (state.artwork !== 'custom' && !library[state.artwork]) return 'This example could not be loaded. Choose another one or import your own SVG.'
  const source = artworkSource(state, library)
  if (validated?.source !== source) validated = { source, result: validateSvg(source) }
  return validated.result
}

function settle(history: History, present: StudioState, library: ArtworkLibrary): History {
  const error = check(present, library)
  return { ...history, present, error, committed: error ? history.committed : present }
}

export function historyReducer(library: ArtworkLibrary) {
  return (history: History, action: HistoryAction): History => {
    switch (action.type) {
      case 'edit': {
        const edited = { ...history.present, ...action.patch }
        const present = refitSolidGlass(history.present, artworkSource(history.present, library), edited, artworkSource(edited, library))
        const coalesce = action.key === history.lastKey && action.at - history.lastAt < COALESCE_MS
        const past = coalesce ? history.past : [...history.past, history.present].slice(-LIMIT)
        return { ...settle(history, present, library), past, future: [], lastKey: action.key, lastAt: action.at }
      }
      case 'replace':
        return { ...settle(history, action.state, library), past: [...history.past, history.present].slice(-LIMIT), future: [], lastKey: null }
      case 'reject':
        return { ...history, error: action.error }
      case 'undo': {
        const previous = history.past.at(-1)
        if (!previous) return history
        return { ...settle(history, previous, library), past: history.past.slice(0, -1), future: [history.present, ...history.future], lastKey: null }
      }
      case 'redo': {
        const [next, ...future] = history.future
        if (!next) return history
        return { ...settle(history, next, library), past: [...history.past, history.present], future, lastKey: null }
      }
    }
  }
}
