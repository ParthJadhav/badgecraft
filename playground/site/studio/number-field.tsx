import { useLayoutEffect, useRef, useState } from 'react'

type Reading = { mode: 'auto' } | { mode: 'fixed'; value: number }

interface NumberFieldProps {
  field: {
    min: number
    max: number
    step: number
    slot?: string
    displayScale?: number
    format?: (value: number) => string
  }
  reading: Reading
  label: string
  onChange: (value: number) => void
  overridden: boolean
  disabled: boolean
}

export function NumberField({ field, reading, label, onChange, overridden, disabled }: NumberFieldProps) {
  const cancelled = useRef(false)
  const [draft, setDraft] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const editing = draft !== null
  useLayoutEffect(() => {
    if (editing) input.current?.select()
  }, [editing])
  const scale = field.displayScale ?? 1
  const formatted = reading.mode === 'auto' ? 'Auto' : field.format?.(reading.value) ?? String(reading.value)
  // Auto and an explicit width can share the same slider position.
  const initialText = reading.mode === 'auto' ? 'Auto' : String(Number((reading.value * scale).toFixed(2)))
  const unit = field.format?.(field.max).match(/[%°×]$/)?.[0] ?? ''
  const name = field.slot ? `${field.slot} ${label}` : label
  const limit = (n: number) => Number((n * scale).toFixed(2))

  function commit() {
    setDraft(null)
    if (cancelled.current || draft === null || draft === initialText) return
    const text = draft.trim().replace(',', '.')
    const number = unit && text.endsWith(unit) ? text.slice(0, -1).trim() : text
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(number)) return
    const position = (Number(number) / scale - field.min) / field.step
    if (!Number.isFinite(position)) return
    // Correct binary drift at decimal half steps (e.g. 1.45% -> 14.499999999999998).
    const steps = Math.round(position + Number.EPSILON * Math.max(1, Math.abs(position)) * 2)
    const snapped = Number((field.min + steps * field.step).toFixed(6))
    const next = Math.max(field.min, Math.min(field.max, snapped))
    if (reading.mode === 'auto' || next !== reading.value) onChange(next)
  }

  return (
    <input
      ref={input}
      className={overridden ? 'range-value is-custom' : 'range-value'}
      type="text"
      inputMode="decimal"
      disabled={disabled}
      aria-label={`${name} value${unit ? ` (${unit})` : ''}`}
      title={`Type a value from ${limit(field.min)} to ${limit(field.max)}${unit}. Enter to apply, Escape to cancel.`}
      value={draft ?? formatted}
      onFocus={() => {
        cancelled.current = false
        setDraft(initialText)
      }}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') {
          event.preventDefault()
          cancelled.current = true
          event.currentTarget.blur()
        } else if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
    />
  )
}
