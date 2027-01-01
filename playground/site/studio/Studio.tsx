import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { samples } from '../shared/samples'
import type { ArtworkLibrary } from '../shared/artwork'
import { isMac } from '../shared/hooks'
import { CheckIcon, CodeIcon, DownloadIcon, Logo, RedoIcon, UndoIcon } from '../shared/icons'
import { CodeDialog } from './CodeDialog'
import { ButtonLabel } from './controls'
import { exportPng } from './export-png'
import { artworkSource, createHistory, historyReducer } from './history'
import { Inspector, type Edit } from './Inspector'
import { currentOptions, defaultState, isSampleId, MAX_SVG_BYTES, readSavedDraft, STORAGE_KEY, SVG_TOO_LARGE, type StudioState } from './model'
import { Stage } from './Stage'

interface Start {
  state: StudioState
  message: string | null
  storageOk: boolean
  fromLink: boolean
}

/** A gallery link wins over the saved draft; a blocked storage never breaks the Studio. */
function readStart(): Start {
  const sample = new URLSearchParams(location.search).get('sample')
  if (isSampleId(sample)) {
    const title = samples.find((item) => item.id === sample)?.title
    return { state: defaultState(sample), message: `Loaded the “${title}” recipe.`, storageOk: true, fromLink: true }
  }
  try {
    const saved = readSavedDraft(localStorage)
    return { state: saved ?? defaultState(), message: saved ? 'Welcome back. Your last draft is restored.' : null, storageOk: true, fromLink: false }
  } catch {
    return { state: defaultState(), message: null, storageOk: false, fromLink: false }
  }
}

interface Notice {
  id: number
  text: string
  /** The state this notice's reset produced; Undo is offered only while it is current. */
  reset?: StudioState
}

const EXPORT_SIZES = [128, 256, 512, 1024, 2048] as const
const shortcut = isMac ? '⌘' : 'Ctrl+'

export function Studio({ library }: { library: ArtworkLibrary }) {
  const [start] = useState(readStart)
  const reducer = useMemo(() => historyReducer(library), [library])
  const [history, dispatch] = useReducer(reducer, start.state, (state) => createHistory(state, library))
  const { present, committed, error, importError } = history
  const pending = present !== committed
  // A fallback for an invalid restored draft is also just a preview.
  const preview = !history.hasEdited && (start.fromLink || pending)
  const [storageOk, setStorageOk] = useState(start.storageOk)
  const [notice, setNotice] = useState<Notice | null>(start.message ? { id: 0, text: start.message } : null)
  // Once another change supersedes the reset, its Undo would reverse that change instead.
  if (notice?.reset && notice.reset !== present) setNotice(null)
  const [codeOpen, setCodeOpen] = useState(false)
  const [exportSize, setExportSize] = useState<number>(1024)
  const [exporting, setExporting] = useState(false)
  const [dropActive, setDropActive] = useState(false)
  const importToken = useRef(0)

  const notify = useCallback((text: string, reset?: StudioState) => setNotice((previous) => ({ id: (previous?.id ?? 0) + 1, text, reset })), [])
  const edit: Edit = useCallback((patch, key) => dispatch({ type: 'edit', patch, key, at: performance.now() }), [])
  const source = artworkSource(committed, library)

  const importFile = useCallback(async (file: File | undefined) => {
    if (!file) return
    const token = ++importToken.current
    if (!/\.svg$/i.test(file.name) && file.type !== 'image/svg+xml') {
      dispatch({ type: 'refuseImport', error: 'Choose an .svg file. Export your artwork as SVG from your design tool first.' })
      return
    }
    if (file.size > MAX_SVG_BYTES) {
      dispatch({ type: 'refuseImport', error: SVG_TOO_LARGE })
      return
    }
    try {
      const text = await file.text()
      if (token !== importToken.current) return
      dispatch({ type: 'edit', patch: { artwork: 'custom', custom: text, customName: file.name }, key: 'import', at: performance.now() })
    } catch {
      if (token === importToken.current) dispatch({ type: 'refuseImport', error: 'Could not read this file. Try importing it again.' })
    }
  }, [])

  // Drop an SVG anywhere on the page.
  useEffect(() => {
    let depth = 0
    const hasFiles = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes('Files'))
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return
      depth++
      setDropActive(true)
    }
    const over = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault()
    }
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDropActive(false)
    }
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      depth = 0
      setDropActive(false)
      void importFile(event.dataTransfer?.files[0])
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [importFile])

  // Undo and redo. Text fields keep their own native undo.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.matches('textarea, input[type=text], input:not([type])')) return
      const key = event.key.toLowerCase()
      if (key === 'z' || key === 'y') {
        event.preventDefault()
        dispatch({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // A gallery link is applied once; a reload then restores the saved draft.
  useEffect(() => {
    if (start.fromLink) window.history.replaceState(null, '', location.pathname)
  }, [start.fromLink])

  // Save the last draft that rendered correctly.
  useEffect(() => {
    if (preview) return
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(committed))
      } catch {
        setStorageOk(false)
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [committed, preview])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), notice.reset ? 6000 : 3200)
    return () => clearTimeout(timer)
  }, [notice])

  const download = async () => {
    setExporting(true)
    notify(`Rendering a ${exportSize} × ${exportSize} PNG…`)
    try {
      await exportPng({ ...currentOptions(committed), svg: source }, exportSize)
      notify(`Downloaded a ${exportSize} × ${exportSize} PNG with a transparent background.`)
    } catch (reason) {
      notify(`Export failed. ${reason instanceof Error ? reason.message : String(reason)}`)
    } finally {
      setExporting(false)
    }
  }

  const reset = () => {
    const state = defaultState()
    dispatch({ type: 'replace', state })
    notify('Reset to the starting badge.', state)
  }

  const saveLabel = !storageOk ? 'Not saved: browser storage is blocked' : pending ? 'Fix the artwork to save' : preview ? 'Preview · Edit to save' : 'Saved on this device'
  const blocked = pending || Boolean(error)

  return (
    <div className="studio">
      <header className="topbar">
        <a className="brand" href="./index.html" aria-label="badgecraft home">
          <Logo />
          <span className="brand-name">badgecraft</span>
          <span className="brand-tag">Studio</span>
        </a>
        <div className="topbar-history">
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => dispatch({ type: 'undo' })} disabled={!history.past.length} aria-label="Undo" title={`Undo (${shortcut}Z)`}>
            <UndoIcon />
          </button>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => dispatch({ type: 'redo' })} disabled={!history.future.length} aria-label="Redo" title={`Redo (${isMac ? '⇧⌘Z' : 'Ctrl+Y'})`}>
            <RedoIcon />
          </button>
          <button type="button" className="btn btn-ghost topbar-reset" onClick={reset}>Reset</button>
          <span className={storageOk && !pending ? 'save-state' : 'save-state is-warning'} role="status">
            {storageOk && !pending && !preview && <CheckIcon width={13} height={13} />}
            <span>{saveLabel}</span>
          </span>
        </div>
        <div className="topbar-actions">
          <button type="button" className="btn" onClick={() => setCodeOpen(true)} disabled={blocked}>
            <CodeIcon /> <span>Get code</span>
          </button>
          <div className="split">
            <button type="button" className="btn btn-primary" id="png" onClick={download} disabled={blocked || exporting}>
              <DownloadIcon /> <ButtonLabel labels={['Download PNG', 'Rendering…']} current={exporting ? 'Rendering…' : 'Download PNG'} />
            </button>
            <label className="split-select">
              <span className="sr-only">PNG size</span>
              <select id="export-size" value={exportSize} onChange={(event) => setExportSize(Number(event.currentTarget.value))}>
                {EXPORT_SIZES.map((size) => <option key={size} value={size}>{size}px</option>)}
              </select>
            </label>
          </div>
        </div>
      </header>

      <main className="workspace">
        <Stage state={committed} library={library} dropActive={dropActive} onRenderError={(message) => dispatch({ type: 'reject', error: message })} />
        <aside className="inspector" aria-label="Badge settings">
          <Inspector state={present} library={library} error={error} importError={importError} edit={edit} onFile={importFile} />
          <p className="privacy-note">Your artwork never leaves this browser.</p>
        </aside>
      </main>

      <div className="toast-region" role="status" aria-live="polite" id="action-status">
        {notice && (
          <div className="toast" key={notice.id}>
            <span>{notice.text}</span>
            {notice.reset && (
              <button type="button" className="toast-action" onClick={() => { dispatch({ type: 'undo' }); setNotice(null) }}>
                Undo
              </button>
            )}
          </div>
        )}
      </div>

      <CodeDialog open={codeOpen} state={committed} source={source} onClose={() => setCodeOpen(false)} notify={notify} />
    </div>
  )
}
