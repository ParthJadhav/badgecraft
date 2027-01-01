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
  /** Stays true across undo and redo once a valid edit has been made. */
  hasEdited: boolean
  error: string | null
  /** Why the last file was refused. The current artwork is unaffected, so this never blocks export. */
  importError: string | null
  /** Validation of present.custom, even while trying examples. Undefined until checked, null when valid. */
  customError: string | null | undefined
  example: { source: string; error: string | null } | undefined
  lastKey: string | null
  lastAt: number
}

export type HistoryAction =
  | { type: 'edit'; patch: Partial<StudioState>; key: string; at: number }
  | { type: 'replace'; state: StudioState }
  | { type: 'reject'; error: string }
  | { type: 'refuseImport'; error: string }
  | { type: 'undo' }
  | { type: 'redo' }

export function artworkSource(state: StudioState, library: ArtworkLibrary): string {
  return state.artwork === 'custom' ? state.custom : (library[state.artwork] ?? '')
}

export function createHistory(state: StudioState, library: ArtworkLibrary): History {
  const validation = check(state, library)
  // A restored draft that no longer renders still opens, over a working preview.
  return { past: [], present: state, future: [], committed: validation.error ? defaultState() : state, hasEdited: false, ...validation, importError: null, lastKey: null, lastAt: 0 }
}

function check(state: StudioState, library: ArtworkLibrary, previous?: History) {
  // Use the draft itself as the key so discarded pastes aren't retained by validation.
  const customError = previous?.present.custom === state.custom ? previous.customError : undefined
  const example = previous?.example
  if (state.artwork === 'custom') {
    const error = customError === undefined ? validateSvg(state.custom) : customError
    return { customError: error, example, error }
  }

  const source = library[state.artwork]
  if (!source) return { customError, example, error: 'This example could not be loaded. Choose another one or import your own SVG.' }
  const checked = example?.source === source ? example : { source, error: validateSvg(source) }
  return { customError, example: checked, error: checked.error }
}

function settle(history: History, present: StudioState, library: ArtworkLibrary, reset = false): History {
  const validation = check(present, library, history)
  const committed = validation.error ? history.committed : present
  // Reset explicitly replaces the saved draft even when the preview already matches the default.
  const hasEdited = history.hasEdited || (!validation.error &&
    (reset || (Object.keys(committed) as (keyof StudioState)[]).some((key) => committed[key] !== history.committed[key])))
  return { ...history, present, ...validation, importError: null, committed, hasEdited }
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
        return { ...settle(history, action.state, library, true), past: [...history.past, history.present].slice(-LIMIT), future: [], lastKey: null }
      case 'reject':
        return { ...history, error: action.error }
      case 'refuseImport':
        return { ...history, importError: action.error }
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
