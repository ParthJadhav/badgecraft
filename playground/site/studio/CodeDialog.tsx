import { useEffect, useMemo, useRef, useState } from 'react'
import { FrameworkIcon } from '../shared/framework-icons'
import { copyText } from '../shared/hooks'
import { CheckIcon, CloseIcon, CopyIcon } from '../shared/icons'
import { ButtonLabel } from './controls'
import { codeFormats, generateCode, type CodeFormat, type StudioState } from './model'

type CopyTarget = { what: 'code' | 'install'; text: string }

interface CodeDialogProps {
  open: boolean
  state: StudioState
  source: string
  onClose: () => void
  notify: (text: string) => void
}

export function CodeDialog({ open, state, source, onClose, notify }: CodeDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const pre = useRef<HTMLPreElement>(null)
  const [format, setFormat] = useState<CodeFormat>('react')
  const [copied, setCopied] = useState<CopyTarget | null>(null)
  const pending = useRef<CopyTarget | null>(null)
  const code = useMemo(() => (open ? generateCode(state, source, format) : ''), [open, state, source, format])
  const codeCopied = copied?.what === 'code' && copied.text === code
  const current = codeFormats.find((item) => item.id === format) ?? codeFormats[0]

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    else if (!open && element.open) element.close()
  }, [open])

  useEffect(() => {
    if (pending.current?.what === 'code') pending.current = null
    setCopied(previous => previous?.what === 'code' ? null : previous)
  }, [code])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(null), 1800)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = async (text: string, what: CopyTarget['what'], fallback?: HTMLElement | null) => {
    const target = { what, text }
    pending.current = target
    const success = await copyText(text, fallback)
    if (pending.current !== target) {
      if (success && what === 'code') setCopied(previous => previous?.what === 'install' ? null : previous)
      return
    }
    pending.current = null
    if (success) {
      setCopied(target)
      notify(what === 'code' ? 'Code copied. It includes your artwork and settings.' : 'Install command copied.')
    } else notify('Clipboard unavailable. The code is selected: press ⌘C or Ctrl+C.')
  }

  return (
    <dialog ref={dialog} className="code-dialog" aria-labelledby="code-title" onClose={onClose} onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="code-dialog-inner">
        <header className="code-dialog-head">
          <div>
            <h2 id="code-title">Use it in your app</h2>
            <p>Working code with your artwork and settings built in.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <CloseIcon />
          </button>
        </header>
        <div className="tabs code-tabs" role="tablist" aria-label="Framework">
          {codeFormats.map((item) => (
            <button key={item.id} type="button" role="tab" className="tab" id={`tab-${item.id}`} aria-selected={item.id === format} aria-controls="code-panel" onClick={() => setFormat(item.id)}>
              <FrameworkIcon framework={item.id} />
              {item.label}
            </button>
          ))}
        </div>
        <div className="code-step">
          <span className="code-step-index">1</span>
          {current.install ? (
            <div className="install-line">
              <code>{current.install}</code>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(current.install ?? '', 'install')} aria-label="Copy install command">
                {copied?.what === 'install' && copied.text === current.install ? <CheckIcon /> : <CopyIcon />}
              </button>
            </div>
          ) : (
            <p className="code-step-text">No install needed. It loads from a CDN.</p>
          )}
        </div>
        <div className="code-step code-step-main">
          <span className="code-step-index">2</span>
          <div className="code-file" id="code-panel" role="tabpanel" aria-labelledby={`tab-${format}`}>
            <div className="code-file-head">
              <span>{current.file}</span>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => copy(code, 'code', pre.current)}>
                {codeCopied ? <CheckIcon /> : <CopyIcon />}
                <ButtonLabel labels={['Copy code', 'Copied']} current={codeCopied ? 'Copied' : 'Copy code'} />
              </button>
            </div>
            <pre ref={pre} className="code" id="code" tabIndex={0} aria-label="Generated code">{code}</pre>
          </div>
        </div>
      </div>
    </dialog>
  )
}
