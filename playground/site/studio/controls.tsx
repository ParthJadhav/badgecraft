import { useId, type CSSProperties, type ReactNode } from 'react'
import { ResetIcon } from '../shared/icons'
import { NumberField } from './number-field'
import type { RangeField } from './model'

interface Choice<T extends string> {
  value: T
  label: string
  /** CSS background for a swatch, or an icon for a segmented control. */
  swatch?: string
  icon?: ReactNode
}

interface ChoiceGroupProps<T extends string> {
  name: string
  label: string
  value: T
  choices: Array<Choice<T>>
  onChange: (value: T) => void
  /** Shown after the label, e.g. "Customized". */
  note?: ReactNode
}

/** Alternative button labels: the width fits the longest, and only the current one is seen and read out. */
export function ButtonLabel({ labels, current }: { labels: string[]; current: string }) {
  return (
    <span className="btn-label">
      {labels.map((text) => <span key={text} className={text === current ? undefined : 'is-idle'}>{text}</span>)}
    </span>
  )
}

interface SwatchesProps<T extends string> extends ChoiceGroupProps<T> {
  /** Follows the last swatch. */
  extra?: ReactNode
}

/** Round material swatches with the selected name in the heading. */
export function Swatches<T extends string>({ name, label, value, choices, onChange, note, extra }: SwatchesProps<T>) {
  const current = choices.find((choice) => choice.value === value)
  return (
    <fieldset className="control">
      <legend className="control-head">
        <span className="control-label">{label}</span>
        <span className="control-value">{current?.label}{note}</span>
      </legend>
      <div className="swatches">
        {choices.map((choice) => (
          <label key={choice.value} className="swatch" title={choice.label}>
            <input type="radio" name={name} value={choice.value} checked={choice.value === value} onChange={() => onChange(choice.value)} className="choice-input" />
            <span className="swatch-chip" style={{ background: choice.swatch }} aria-hidden="true" />
            <span className="sr-only">{choice.label}</span>
          </label>
        ))}
        {extra}
      </div>
    </fieldset>
  )
}

/** A row of mutually exclusive options, text or icon. */
export function Segmented<T extends string>({ name, label, value, choices, onChange, note }: ChoiceGroupProps<T>) {
  const iconOnly = choices.every((choice) => choice.icon)
  return (
    <fieldset className="control">
      <legend className="control-head">
        <span className="control-label">{label}</span>
        {iconOnly ? <span className="control-value">{choices.find((choice) => choice.value === value)?.label}{note}</span> : note}
      </legend>
      <div className={iconOnly ? 'segmented segmented-icons' : 'segmented'}>
        {choices.map((choice) => (
          <label key={choice.value} className="segment" title={iconOnly ? choice.label : undefined}>
            <input type="radio" name={name} value={choice.value} checked={choice.value === value} onChange={() => onChange(choice.value)} className="choice-input" />
            <span className="segment-face">{choice.icon ?? choice.label}</span>
            {iconOnly && <span className="sr-only">{choice.label}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

interface RangeProps {
  value: number | { auto: number }
  field: RangeField
  onChange: (value: number) => void
  /** Present when the value follows a preset; restores it. */
  onReset?: () => void
  overridden?: boolean
  disabled?: boolean
  label?: string
  /** What the reset button restores, when it is not a material preset. */
  resetLabel?: string
}

export function Range(props: RangeProps) {
  const { field, onChange, onReset, overridden = false, disabled = false, label = field.label, resetLabel } = props
  const value = typeof props.value === 'number' ? props.value : props.value.auto
  const id = useId()
  const fill = ((value - field.min) / (field.max - field.min)) * 100
  const slot = field.slot ? `${field.slot} ` : ''
  return (
    <div className={disabled ? 'range is-disabled' : 'range'}>
      <div className="range-head">
        <label htmlFor={id} className="control-label">{label}</label>
        <NumberField field={field} reading={typeof props.value !== 'number' ? { mode: 'auto' } : { mode: 'fixed', value }} label={label} onChange={onChange} overridden={overridden} disabled={disabled} />
        {onReset && (
          <button type="button" className="range-reset" onClick={onReset} disabled={!overridden} aria-label={resetLabel ?? `Restore ${slot}${field.label.toLowerCase()} to preset`} title={resetLabel ?? 'Restore preset value'}>
            <ResetIcon width={13} height={13} />
          </button>
        )}
      </div>
      <input
        id={id}
        type="range"
        name={field.key}
        min={field.min}
        max={field.max}
        step={field.step}
        value={value}
        disabled={disabled}
        aria-label={field.slot ? `${field.slot} ${field.label}` : undefined}
        aria-valuetext={typeof props.value !== 'number' ? 'Auto' : field.format?.(value)}
        aria-describedby={field.hint ? `${id}-hint` : undefined}
        style={{ '--fill': `${fill}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
      {field.hint && <p id={`${id}-hint`} className="range-hint">{field.hint}</p>}
    </div>
  )
}

export function Switch({ name, label, hint, checked, onChange }: { name: string; label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const id = useId()
  return (
    <div className="switch-row">
      <label htmlFor={id}>
        <span className="control-label">{label}</span>
        {hint && <span className="range-hint">{hint}</span>}
      </label>
      <input id={id} type="checkbox" role="switch" name={name} className="switch" checked={checked} onChange={(event) => onChange(event.currentTarget.checked)} />
    </div>
  )
}

/** A collapsible group of advanced settings. */
export function Disclosure({ title, summary, children, defaultOpen = false }: { title: string; summary?: string; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="disclosure" open={defaultOpen}>
      <summary>
        <span className="disclosure-title">{title}</span>
        {summary && <span className="disclosure-summary">{summary}</span>}
        <svg className="disclosure-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </summary>
      <div className="disclosure-body">{children}</div>
    </details>
  )
}

export function ColorField({ name, label, hint, value, valueLabel, onChange, reset }: {
  name: string
  label: string
  hint?: string
  value: string
  valueLabel?: string
  onChange: (value: string) => void
  reset?: { label: string; disabled: boolean; onClick: () => void }
}) {
  const id = useId()
  return (
    <div className="switch-row">
      <label htmlFor={id}>
        <span className="control-label">{label}</span>
        {hint && <span className="range-hint">{hint}</span>}
      </label>
      <span className="color-field">
        <code>{valueLabel ?? value}</code>
        <input id={id} type="color" name={name} value={value} onChange={(event) => onChange(event.currentTarget.value)} />
        {reset && (
          <button type="button" className="range-reset" onClick={reset.onClick} disabled={reset.disabled} aria-label={reset.label} title={reset.label}>
            <ResetIcon width={13} height={13} />
          </button>
        )}
      </span>
    </div>
  )
}
