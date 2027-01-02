import { defaults, framePaths, type FrameShape, type MaterialPreset, type MaterialSlot } from 'badgecraft'
import { useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { artworks, type ArtworkId, type ArtworkLibrary } from '../shared/artwork'
import { accentChoices, baseChoices, enamelChoices, environmentChoices, environmentSwatch, frameChoices, label, metalChoices, swatch, withCurrent } from '../shared/finishes'
import { PasteIcon, UploadIcon } from '../shared/icons'
import { ColorField, Disclosure, Range, Segmented, Swatches, Switch } from './controls'
import { artworkSource } from './history'
import { choosePreset, effectiveValue, frostRange, isCustomized, labeledChoices, presetKeys, ranges, solidGlassPatch, type PresetKey, type RangeField, type StudioState } from './model'
import { ensureNamespaces } from '../../../src/svg/prepare'

export type Edit = (patch: Partial<StudioState>, key: string) => void

interface InspectorProps {
  state: StudioState
  library: ArtworkLibrary
  error: string | null
  importError: string | null
  edit: Edit
  onFile: (file: File | undefined) => void
}

export function Inspector({ state, library, error, importError, edit, onFile }: InspectorProps) {
  return (
    <div className="inspector-scroll">
      <section className="step" aria-labelledby="step-artwork">
        <StepHeading id="step-artwork" index={1} title="Artwork" detail="Drop in your own SVG. It stays on this device." />
        <ArtworkPicker state={state} library={library} error={error} importError={importError} edit={edit} onFile={onFile} />
      </section>
      <section className="step" aria-labelledby="step-finish">
        <StepHeading id="step-finish" index={2} title="Finish" detail="Choose the materials and frame." />
        <FinishControls state={state} library={library} edit={edit} />
      </section>
      <section className="step step-advanced" aria-labelledby="step-refine">
        <StepHeading id="step-refine" index={3} title="Fine-tune" detail="Optional. Every change is live and undoable." />
        <MaterialDetails state={state} edit={edit} />
        <ShapeDetails state={state} edit={edit} />
        <LightingDetails state={state} edit={edit} />
        <MotionDetails state={state} edit={edit} />
      </section>
    </div>
  )
}

function StepHeading({ id, index, title, detail }: { id: string; index: number; title: string; detail: string }) {
  return (
    <header className="step-head">
      <span className="step-index" aria-hidden="true">{index}</span>
      <div>
        <h2 id={id}>{title}</h2>
        <p>{detail}</p>
      </div>
    </header>
  )
}

const svgDataUrl = (source: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ensureNamespaces(source))}`

function ArtworkPicker({ state, library, error, importError, edit, onFile }: InspectorProps) {
  const fileInput = useRef<HTMLInputElement>(null)
  const pasteId = useId()
  const [pasteOpen, setPasteOpen] = useState(false)
  const examples = useMemo(() => artworks.map(({ id, title }) => {
    const source = library[id]
    return { id, title, preview: source && svgDataUrl(source) }
  }), [library])
  const customPreview = useMemo(() => (state.custom && !error ? svgDataUrl(state.custom) : null), [state.custom, error])
  const choose = (artwork: ArtworkId | 'custom') => edit({ artwork }, 'artwork')
  return (
    <>
      <fieldset className="artwork-grid">
        <legend className="sr-only">Artwork</legend>
        {examples.map((artwork) => (
          <label key={artwork.id} className="artwork-tile" title={artwork.title}>
            <input type="radio" name="artwork" value={artwork.id} checked={state.artwork === artwork.id} onChange={() => choose(artwork.id)} className="choice-input" disabled={!artwork.preview} />
            <img src={artwork.preview} alt="" width="40" height="40" loading="lazy" decoding="async" />
            <span className="sr-only">{artwork.title}</span>
          </label>
        ))}
        {state.custom ? (
          <label className="artwork-tile artwork-custom" title={state.customName || 'Your SVG'}>
            <input type="radio" name="artwork" value="custom" checked={state.artwork === 'custom'} onChange={() => choose('custom')} className="choice-input" />
            {customPreview ? <img src={customPreview} alt="" width="40" height="40" /> : <span className="artwork-custom-mark" aria-hidden="true">SVG</span>}
            <span className="sr-only">Your SVG</span>
          </label>
        ) : null}
      </fieldset>
      <div className="artwork-actions">
        <button type="button" className="btn artwork-upload" onClick={() => fileInput.current?.click()}>
          <UploadIcon /> Upload SVG
        </button>
        <button type="button" className="btn btn-ghost artwork-paste" aria-expanded={pasteOpen} aria-controls={`${pasteId}-field`} onClick={() => setPasteOpen(!pasteOpen)}>
          <PasteIcon /> {state.artwork === 'custom' ? 'Edit SVG code' : 'Paste SVG code'}
        </button>
        <input
          ref={fileInput}
          id="svg-file"
          type="file"
          accept=".svg,image/svg+xml"
          className="sr-only"
          tabIndex={-1}
          aria-label="Upload SVG file"
          onChange={(event) => {
            onFile(event.currentTarget.files?.[0])
            event.currentTarget.value = ''
          }}
        />
      </div>
      {importError && <p className="field-error" role="alert" id="import-error">{importError}</p>}
      {error && <p className="field-error" role="alert" id="artwork-error">{error}{state.artwork === 'custom' ? ' Your last good preview is still shown.' : ''}</p>}
      <div className="paste" id={`${pasteId}-field`} hidden={!pasteOpen}>
        <label htmlFor={pasteId} className="sr-only">SVG source</label>
        <textarea
          id={pasteId}
          name="custom"
          value={state.custom}
          spellCheck={false}
          placeholder={'<svg viewBox="0 0 24 24">…</svg>'}
          aria-invalid={state.artwork === 'custom' && error ? true : undefined}
          aria-describedby={error ? 'artwork-error' : undefined}
          onChange={(event) => edit({ custom: event.currentTarget.value, artwork: 'custom', customName: 'Pasted SVG' }, 'custom')}
        />
      </div>
    </>
  )
}

const frameIcon = (shape: FrameShape | 'none') =>
  shape === 'none' ? (
    <svg width="20" height="20" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" strokeWidth="7" strokeDasharray="10 12" /></svg>
  ) : (
    <svg width="20" height="20" viewBox="0 0 100 100" aria-hidden="true"><path d={framePaths[shape]} fill="currentColor" /></svg>
  )

const materialChoices = (names: MaterialPreset[]) => names.map((name) => ({ value: name, label: label(name), swatch: swatch(name) }))
const customNote = <span className="control-note"> · customized</span>

function FinishControls({ state, library, edit }: Pick<InspectorProps, 'state' | 'library' | 'edit'>) {
  const baseColor = String(effectiveValue(state, 'baseColor'))
  return (
    <div className="stack">
      <button type="button" className="btn look-glass" onClick={() => edit(solidGlassPatch(state, artworkSource(state, library)), 'solid-glass')}>
        <span className="swatch-chip" style={{ background: swatch('glass') }} aria-hidden="true" />
        <span>
          Solid glass
          <span className="range-hint">Thick, rounded glass, tinted to suit your artwork</span>
        </span>
      </button>
      <Swatches name="metal" label="Metal" value={state.metal} choices={materialChoices(withCurrent(metalChoices, state.metal))} onChange={(preset) => edit(choosePreset('metal', preset), 'metal')} note={isCustomized(state, 'metal') ? customNote : null} />
      <Swatches name="enamel" label="Enamel" value={state.enamel} choices={materialChoices(withCurrent(enamelChoices, state.enamel))} onChange={(preset) => edit(choosePreset('enamel', preset), 'enamel')} note={isCustomized(state, 'enamel') ? customNote : null} />
      <Swatches
        name="base"
        label="Backplate"
        value={state.base}
        choices={materialChoices(withCurrent(baseChoices, state.base))}
        onChange={(preset) => edit(choosePreset('base', preset), 'base')}
        note={isCustomized(state, 'base') ? customNote : null}
        extra={
          <label className={state.baseColor === null ? 'color-well' : 'color-well is-picked'} style={{ '--picked': state.baseColor } as CSSProperties} title="Custom backplate colour">
            <span className="sr-only">Backplate colour</span>
            <input type="color" name="baseColor" value={baseColor} onChange={(event) => edit({ baseColor: event.currentTarget.value }, 'baseColor')} />
          </label>
        }
      />
      <Segmented
        name="frame"
        label="Frame"
        value={state.frame}
        choices={frameChoices.map((shape) => ({ value: shape, label: shape === 'none' ? 'No frame' : label(shape), icon: frameIcon(shape) }))}
        onChange={(frame) => edit({ frame }, 'frame')}
      />
      {state.frame !== 'none' && (
        <div className="frame-options">
          <PlainRange field={ranges.framePadding} state={state} edit={edit} />
          <PlainRange field={ranges.innerRing} state={state} edit={edit} />
        </div>
      )}
      <Segmented
        name="mode"
        label="Style"
        value={state.mode}
        choices={labeledChoices.mode}
        onChange={(mode) => edit({ mode }, 'mode')}
      />
    </div>
  )
}

function PresetRange({ field, state, edit }: { field: RangeField & { key: PresetKey; slot: keyof typeof presetKeys }; state: StudioState; edit: Edit }) {
  return (
    <Range
      field={field}
      value={Number(effectiveValue(state, field.key))}
      overridden={state[field.key] !== null}
      onChange={(value) => edit({ [field.key]: value }, field.key)}
      onReset={() => edit({ [field.key]: null }, `${field.key}-reset`)}
    />
  )
}

function PlainRange({ field, state, edit, disabled }: { field: RangeField; state: StudioState; edit: Edit; disabled?: boolean }) {
  return <Range field={field} value={Number(state[field.key])} disabled={disabled} onChange={(value) => edit({ [field.key]: value }, field.key)} />
}

const glassTintLabel = { metal: 'Rim and detail tint', enamel: 'Fill tint', base: 'Backplate tint', accent: 'Accent tint' }

function GlassControls({ slot, state, edit }: { slot: MaterialSlot; state: StudioState; edit: Edit }) {
  const colorKey = `${slot}Color` as const
  const tint = state[colorKey]
  // Raised parts can use the SVG's colours once the whole artwork is sculpted.
  const canUseSvg = slot === 'enamel' || (slot === 'metal' && state.mode === 'embossed')
  const svgColours = tint === null && (slot === 'enamel' || (slot === 'metal' && state.metalUseSvgColor === true))
  return (
    <>
      <ColorField
        name={`${slot}Tint`}
        label={glassTintLabel[slot]}
        valueLabel={svgColours ? 'SVG' : undefined}
        value={String(effectiveValue(state, colorKey))}
        onChange={(color) => edit({ [colorKey]: color, ...(slot === 'metal' && { metalUseSvgColor: null }) }, colorKey)}
        reset={{
          label: canUseSvg ? 'Restore SVG fill colours' : `Restore ${slot} glass tint`,
          disabled: canUseSvg ? svgColours : tint === null,
          onClick: () => edit({ [colorKey]: null, ...(slot === 'metal' && { metalUseSvgColor: canUseSvg || null }) }, `${colorKey}-reset`),
        }}
      />
      <PresetRange field={ranges[`${slot}Transmission`]} state={state} edit={edit} />
      <PresetRange field={{ ...ranges[`${slot}Roughness`], ...frostRange }} state={state} edit={edit} />
    </>
  )
}

function MaterialDetails({ state, edit }: { state: StudioState; edit: Edit }) {
  const customized = Object.values(presetKeys).flat().filter((key) => state[key] !== null).length
  return (
    <Disclosure title="Materials" summary={customized ? `${customized} customized` : `${label(state.metal)} · ${label(state.enamel)}`}>
      <ColorField name="color" label="Icon colour" hint="Fills parts of the SVG that use currentColor" value={state.color} onChange={(color) => edit({ color }, 'color')} />
      <h3 className="group-title">{label(state.metal)} · rim and raised details</h3>
      {state.metal === 'glass'
        ? <GlassControls slot="metal" state={state} edit={edit} />
        : <PresetRange field={ranges.metalRoughness} state={state} edit={edit} />}
      <PresetRange field={ranges.metalBrushed} state={state} edit={edit} />
      <PresetRange field={ranges.metalIridescence} state={state} edit={edit} />
      <h3 className="group-title">{label(state.enamel)} · coloured fills</h3>
      {state.enamel === 'glass'
        ? <GlassControls slot="enamel" state={state} edit={edit} />
        : <PresetRange field={ranges.enamelRoughness} state={state} edit={edit} />}
      <PresetRange field={ranges.enamelClearcoat} state={state} edit={edit} />
      <PresetRange field={ranges.enamelMetalness} state={state} edit={edit} />
      <PresetRange field={ranges.enamelFlakes} state={state} edit={edit} />
      {state.base === 'glass' && (
        <>
          <h3 className="group-title">Glass · backplate</h3>
          <GlassControls slot="base" state={state} edit={edit} />
        </>
      )}
      <Swatches name="accent" label="Accent parts" value={state.accent} choices={materialChoices(withCurrent(accentChoices, state.accent))} onChange={(preset) => edit(choosePreset('accent', preset), 'accent')} />
      {state.accent === 'glass' && <GlassControls slot="accent" state={state} edit={edit} />}
      <p className="range-hint">Accent applies to SVG parts marked <code>data-material="accent"</code>.</p>
    </Disclosure>
  )
}

function ShapeDetails({ state, edit }: { state: StudioState; edit: Edit }) {
  return (
    <Disclosure title="Shape & depth" summary={`${label(state.profile)} wire`}>
      <h3 className="group-title">Metal</h3>
      <PlainRange field={ranges.depth} state={state} edit={edit} />
      <PlainRange field={ranges.rim} state={state} edit={edit} />
      <Range
        field={ranges.outline}
        value={state.outline ?? { auto: defaults.autoOutline }}
        overridden={state.outline !== null}
        onChange={(outline) => edit({ outline }, 'outline')}
        onReset={() => edit({ outline: null }, 'outline-reset')}
        resetLabel="Set wire width to automatic"
      />
      <PlainRange field={ranges.bevel} state={state} edit={edit} />
      <Segmented
        name="profile"
        label="Wire profile"
        value={state.profile}
        choices={labeledChoices.profile}
        onChange={(profile) => edit({ profile }, 'profile')}
      />
      <h3 className="group-title">Enamel</h3>
      <PlainRange field={ranges.floor} state={state} edit={edit} />
      <PlainRange field={ranges.enamelLevel} state={state} edit={edit} />
      <PlainRange field={ranges.enamelDome} state={state} edit={edit} />
      <PlainRange field={ranges.domeWidth} state={state} edit={edit} />
      <h3 className="group-title">Body</h3>
      <PlainRange field={ranges.thickness} state={state} edit={edit} />
      <PlainRange field={ranges.edge} state={state} edit={edit} />
      <PlainRange field={ranges.smoothing} state={state} edit={edit} />
      <PlainRange field={ranges.ao} state={state} edit={edit} />
      <Switch name="fillHoles" label="Fill holes" hint="Put a backplate behind gaps enclosed by the artwork" checked={state.fillHoles} onChange={(fillHoles) => edit({ fillHoles }, 'fillHoles')} />
    </Disclosure>
  )
}

function LightingDetails({ state, edit }: { state: StudioState; edit: Edit }) {
  return (
    <Disclosure title="Lighting" summary={label(state.environment)}>
      <Swatches name="environment" label="Environment" value={state.environment} choices={environmentChoices.map((name) => ({ value: name, label: label(name), swatch: environmentSwatch[name] }))} onChange={(environment) => edit({ environment }, 'environment')} />
      <PlainRange field={ranges.environmentRotation} state={state} edit={edit} />
      <PlainRange field={ranges.exposure} state={state} edit={edit} />
      <PlainRange field={ranges.shadow} state={state} edit={edit} />
      <Segmented
        name="toneMapping"
        label="Colour response"
        value={state.toneMapping}
        choices={labeledChoices.toneMapping}
        onChange={(toneMapping) => edit({ toneMapping }, 'toneMapping')}
      />
    </Disclosure>
  )
}

function MotionDetails({ state, edit }: { state: StudioState; edit: Edit }) {
  const summary = state.locked ? 'Locked' : labeledChoices.interaction.find((choice) => choice.value === state.interaction)?.label
  return (
    <Disclosure title="Motion & state" summary={summary}>
      <Segmented
        name="interaction"
        label="When touched"
        value={state.interaction}
        choices={labeledChoices.interaction}
        onChange={(interaction) => edit({ interaction }, 'interaction')}
      />
      <Segmented
        name="idle"
        label="At rest"
        value={state.idle}
        choices={labeledChoices.idle}
        onChange={(idle) => edit({ idle }, 'idle')}
      />
      <PlainRange field={ranges.tiltMax} state={state} edit={edit} disabled={state.interaction !== 'tilt'} />
      <h3 className="group-title">Resting angle</h3>
      <PlainRange field={ranges.poseYaw} state={state} edit={edit} />
      <PlainRange field={ranges.posePitch} state={state} edit={edit} />
      <PlainRange field={ranges.poseRoll} state={state} edit={edit} />
      <Switch name="locked" label="Locked" hint="Show as not yet earned" checked={state.locked} onChange={(locked) => edit({ locked }, 'locked')} />
      {state.locked && <ColorField name="lockedColor" label="Locked colour" value={state.lockedColor} onChange={(lockedColor) => edit({ lockedColor }, 'lockedColor')} />}
    </Disclosure>
  )
}
