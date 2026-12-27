import { defaults, materials, resolveMaterial, type BadgeMode, type BadgeOptions, type EnvironmentPreset, type IdleAnimation, type Interaction, type ToneMapping, type FrameShape, type Material as MaterialSpec, type MaterialPreset, type MaterialSlot, type ProfileShape } from 'badgecraft'
import { CDN_ELEMENT, INSTALL } from '../shared/install'
import { samples, solidGlass } from '../shared/samples'
import { isArtworkId, recipeArtwork, type ArtworkId } from '../shared/artwork'
import { environmentChoices, frameChoices, presetNames } from '../shared/finishes'
import { ensureNamespaces, SVG_NS } from '../../../src/svg/prepare'

export const MAX_SVG_BYTES = 1024 * 1024
export const SVG_TOO_LARGE = 'Choose an SVG smaller than 1 MB.'
export const STORAGE_KEY = 'badgecraft.studio.v2'
/** Drafts saved before the rename to badgecraft. */
const LEGACY_STORAGE_KEYS = ['metallic-badge.studio.v2', 'metallic-badge.studio.v1']

export interface StudioState {
  artwork: ArtworkId | 'custom'
  custom: string
  customName: string
  mode: BadgeMode
  frame: FrameShape | 'none'
  innerRing: number
  /** Inset of the artwork inside its frame. */
  framePadding: number
  /** Value of `currentColor` in the artwork. */
  color: string
  metal: MaterialPreset
  metalColor: string | null
  /** Take the raised parts' colour from the SVG instead of the preset. */
  metalUseSvgColor: boolean | null
  metalTransmission: number | null
  metalRoughness: number | null
  metalBrushed: number | null
  metalIridescence: number | null
  enamel: MaterialPreset
  enamelColor: string | null
  enamelTransmission: number | null
  enamelRoughness: number | null
  enamelClearcoat: number | null
  enamelMetalness: number | null
  enamelFlakes: number | null
  base: MaterialPreset
  baseRoughness: number | null
  baseTransmission: number | null
  baseColor: string | null
  accent: MaterialPreset
  accentTransmission: number | null
  accentRoughness: number | null
  accentColor: string | null
  depth: number
  rim: number
  /** Metal wires around filled shapes; `null` follows the library's automatic choice. */
  outline: number | null
  fillHoles: boolean
  floor: number
  enamelDome: number
  thickness: number
  profile: ProfileShape
  bevel: number
  edge: number
  enamelLevel: number
  domeWidth: number
  smoothing: number
  ao: number
  environment: EnvironmentPreset
  environmentRotation: number
  exposure: number
  toneMapping: ToneMapping
  shadow: number
  interaction: Interaction
  idle: IdleAnimation
  tiltMax: number
  poseYaw: number
  posePitch: number
  poseRoll: number
  locked: boolean
  lockedColor: string
}

export type NumberKey = { [K in keyof StudioState]: StudioState[K] extends number | null ? K : never }[keyof StudioState]
/** Material properties that follow their preset until the user overrides them. */
export const presetKeys = {
  metal: ['metalColor', 'metalUseSvgColor', 'metalTransmission', 'metalRoughness', 'metalBrushed', 'metalIridescence'],
  enamel: ['enamelColor', 'enamelTransmission', 'enamelRoughness', 'enamelClearcoat', 'enamelMetalness', 'enamelFlakes'],
  base: ['baseColor', 'baseTransmission', 'baseRoughness'],
  accent: ['accentColor', 'accentTransmission', 'accentRoughness'],
} as const
export type PresetKey = (typeof presetKeys)[keyof typeof presetKeys][number]

export interface RangeField {
  key: NumberKey
  label: string
  hint?: string
  min: number
  max: number
  step: number
  /** Present for preset-derived values that can be restored individually. */
  slot?: keyof typeof presetKeys
  /** Multiply stored values by this factor for numeric entry in the displayed units. */
  displayScale?: number
  format?: (value: number) => string
}

const percent = (value: number) => `${Math.round(value * 100)}%`
/** Fractions of the badge width, shown as a percentage of it. */
const share = (value: number) => `${(value * 100).toFixed(1).replace(/\.0$/, '')}%`
const degrees = (value: number) => `${Math.round(value)}°`

const transmissionRange = { label: 'Transmission', hint: 'How much light passes through the glass', min: 0, max: 1, step: 0.01, displayScale: 100, format: percent }

export const frostRange = { label: 'Frosting', hint: 'Clear to frosted glass', min: 0, max: 1, step: 0.01, displayScale: 100, format: percent }

export const ranges = {
  accentTransmission: { key: 'accentTransmission', slot: 'accent', ...transmissionRange },
  accentRoughness: { key: 'accentRoughness', slot: 'accent', ...frostRange },
  baseRoughness: { key: 'baseRoughness', slot: 'base', ...frostRange },
  baseTransmission: { key: 'baseTransmission', slot: 'base', ...transmissionRange },
  enamelTransmission: { key: 'enamelTransmission', slot: 'enamel', ...transmissionRange },
  metalTransmission: { key: 'metalTransmission', slot: 'metal', ...transmissionRange },
  framePadding: { key: 'framePadding', label: 'Artwork inset', hint: 'Gap between the artwork and the frame edge', min: 0, max: 0.45, step: 0.01, displayScale: 100, format: percent },
  innerRing: { key: 'innerRing', label: 'Inner ring', hint: 'A second line inside the frame', min: 0, max: 0.05, step: 0.002, displayScale: 100 / 0.05, format: (v) => (v ? percent(v / 0.05) : 'Off') },
  metalRoughness: { key: 'metalRoughness', slot: 'metal', label: 'Satin', hint: 'Mirror polish to soft satin', min: 0, max: 1, step: 0.01, displayScale: 100, format: percent },
  metalBrushed: { key: 'metalBrushed', slot: 'metal', label: 'Brushed', hint: 'Fine circular grain', min: 0, max: 1, step: 0.01, displayScale: 100, format: percent },
  metalIridescence: { key: 'metalIridescence', slot: 'metal', label: 'Iridescence', hint: 'Oil-slick colour shift', min: 0, max: 1, step: 0.01, displayScale: 100, format: percent },
  enamelRoughness: { key: 'enamelRoughness', slot: 'enamel', label: 'Satin', hint: 'Glossy to matte colour', min: 0, max: 1, step: 0.01, displayScale: 100, format: percent },
  enamelClearcoat: { key: 'enamelClearcoat', slot: 'enamel', label: 'Clear coat', hint: 'Glassy layer on top', min: 0, max: 1, step: 0.01, displayScale: 100, format: percent },
  enamelMetalness: { key: 'enamelMetalness', slot: 'enamel', label: 'Metallic', hint: 'Candy-paint shimmer', min: 0, max: 1, step: 0.01, displayScale: 100, format: percent },
  enamelFlakes: { key: 'enamelFlakes', slot: 'enamel', label: 'Glitter', hint: 'Sparkling flakes', min: 0, max: 1, step: 0.01, displayScale: 100, format: percent },
  depth: { key: 'depth', label: 'Depth', hint: 'How far the metal stands out', min: 0.01, max: 0.12, step: 0.005, displayScale: 100 / 0.12, format: (v) => percent(v / 0.12) },
  rim: { key: 'rim', label: 'Rim width', hint: 'Metal border around the whole silhouette', min: 0, max: 0.08, step: 0.002, displayScale: 100 / 0.08, format: (v) => percent(v / 0.08) },
  outline: { key: 'outline', label: 'Wire width', hint: 'Metal wires between colours. Auto adds them to multi-colour art without strokes.', min: 0, max: 0.04, step: 0.001, displayScale: 100, format: share },
  bevel: { key: 'bevel', label: 'Bevel width', hint: 'Slope along the edges of raised shapes', min: 0.002, max: 0.16, step: 0.002, displayScale: 100, format: share },
  edge: { key: 'edge', label: 'Edge rounding', hint: 'Softness of the outer edge', min: 0.002, max: 0.05, step: 0.001, displayScale: 100, format: share },
  enamelLevel: { key: 'enamelLevel', label: 'Enamel fill', hint: 'How full the colour pools are', min: 0, max: 1, step: 0.01, displayScale: 100, format: percent },
  domeWidth: { key: 'domeWidth', label: 'Dome spread', hint: 'How far enamel curves up from the walls', min: 0.005, max: 0.15, step: 0.005, displayScale: 100, format: share },
  smoothing: { key: 'smoothing', label: 'Smoothing', hint: 'Softens small details in the relief', min: 0, max: 8, step: 0.1, format: (v) => v.toFixed(1) },
  floor: { key: 'floor', label: 'Recess', hint: 'Height of the areas between wires', min: 0, max: 0.8, step: 0.02, displayScale: 100 / 0.8, format: (v) => percent(v / 0.8) },
  enamelDome: { key: 'enamelDome', label: 'Enamel dome', hint: 'Pillowy colour fields', min: -0.3, max: 0.4, step: 0.01, displayScale: 100, format: (v) => (v * 100).toFixed(0) },
  thickness: { key: 'thickness', label: 'Edge thickness', hint: 'Side wall of the badge', min: 0, max: 0.08, step: 0.002, displayScale: 100 / 0.08, format: (v) => percent(v / 0.08) },
  ao: { key: 'ao', label: 'Contact shadows', hint: 'Darkens creases and corners', min: 0, max: 1, step: 0.01, displayScale: 100, format: percent },
  environmentRotation: { key: 'environmentRotation', label: 'Light direction', min: -180, max: 180, step: 1, format: degrees },
  exposure: { key: 'exposure', label: 'Brightness', min: 0.2, max: 3, step: 0.01, format: (v) => `${v.toFixed(2)}×` },
  shadow: { key: 'shadow', label: 'Drop shadow', min: 0, max: 1, step: 0.01, displayScale: 100, format: percent },
  tiltMax: { key: 'tiltMax', label: 'Tilt range', hint: 'How far the badge leans toward the pointer', min: 0, max: 45, step: 1, format: degrees },
  poseRoll: { key: 'poseRoll', label: 'Rotate', hint: 'Clockwise', min: -45, max: 45, step: 1, format: degrees },
  poseYaw: { key: 'poseYaw', label: 'Turn', hint: 'Left to right', min: -45, max: 45, step: 1, format: degrees },
  posePitch: { key: 'posePitch', label: 'Tip', hint: 'Top to bottom', min: -45, max: 45, step: 1, format: degrees },
} satisfies Record<string, RangeField>

/** The library's frame inset when `frame.padding` is not set (not part of the exported `defaults`). */
const LIBRARY_FRAME_PADDING = 0.22

const { relief, pose } = defaults
/** Library defaults, except that the Studio starts with drag-to-rotate. */
const INITIAL: StudioState = {
  artwork: 'google', custom: '', customName: '', mode: defaults.mode, frame: 'none', innerRing: 0, framePadding: LIBRARY_FRAME_PADDING,
  color: defaults.color,
  metal: 'gold', metalColor: null, metalUseSvgColor: null, metalTransmission: null, metalRoughness: null, metalBrushed: null, metalIridescence: null,
  enamel: 'enamel', enamelColor: null, enamelTransmission: null, enamelRoughness: null, enamelClearcoat: null, enamelMetalness: null, enamelFlakes: null,
  base: 'onyx', baseTransmission: null, baseColor: null, baseRoughness: null,
  accent: 'silver', accentColor: null, accentTransmission: null, accentRoughness: null,
  depth: relief.depth, rim: defaults.rim, outline: null, fillHoles: defaults.fillHoles, floor: relief.floor, enamelDome: relief.enamelDome,
  thickness: relief.thickness, profile: relief.profile, bevel: relief.bevel, edge: relief.edge, enamelLevel: relief.enamelLevel,
  domeWidth: relief.domeWidth, smoothing: relief.smoothing, ao: relief.ao,
  environment: 'studio', environmentRotation: 0, exposure: defaults.exposure, toneMapping: defaults.toneMapping, shadow: defaults.shadow,
  interaction: 'drag', idle: defaults.idle, tiltMax: defaults.tiltMax, poseYaw: pose.yaw, posePitch: pose.pitch, poseRoll: pose.roll,
  locked: false, lockedColor: defaults.lockedColor,
}

const slots = ['metal', 'enamel', 'base', 'accent'] as const

/** The Studio settings for a recipe's materials and relief. */
function recipePatch(options: Omit<BadgeOptions, 'svg'>): Partial<StudioState> {
  const patch: Record<string, unknown> = { ...options.relief }
  for (const slot of slots) {
    const material = options[slot]
    if (!material) continue
    const { preset, ...overrides } = typeof material === 'string' ? { preset: material } : material
    if (preset) Object.assign(patch, choosePreset(slot, preset))
    for (const [key, value] of Object.entries(overrides)) patch[slot + key[0].toUpperCase() + key.slice(1)] = value
  }
  for (const key of ['mode', 'rim', 'outline', 'fillHoles'] as const) if (options[key] !== undefined) patch[key] = options[key]
  return patch as Partial<StudioState>
}

const GLASS_TINT = '#4a7dff'

/** Whether artwork is drawn in one black, grey or white ink, as most icons are. */
export function isSingleInk(source: string, currentColor: string): boolean {
  if (/<image[\s/>]/i.test(source)) return false
  const inks = new Set<string>()
  for (const [, paint] of source.matchAll(/(?:fill|stroke|stop-color)\s*(?:=\s*["']|:)\s*([^"';}]+)/gi)) {
    const ink = paint.trim().toLowerCase().replace(/^currentcolor$/, currentColor.toLowerCase())
    if (/^(none|transparent|inherit|url\()/.test(ink)) continue
    inks.add(ink.replace(/^black$/, '#000').replace(/^white$/, '#fff').replace(/^#([\da-f])([\da-f])([\da-f])$/, '#$1$1$2$2$3$3'))
    if (inks.size > 1) return false
  }
  // Unpainted shapes are black.
  if (inks.size === 0) return true
  const channels = [...inks][0].match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/)?.slice(1).map((value) => parseInt(value, 16))
  return inks.size === 1 && !!channels && Math.max(...channels) - Math.min(...channels) < 24
}

// A frame edit fits both the old and new frame to the same artwork.
let lastInk: { source: string; currentColor: string; single: boolean } | undefined

function singleInkForGlass(source: string, currentColor: string): boolean {
  if (lastInk?.source === source && lastInk.currentColor === currentColor) return lastInk.single
  const single = isSingleInk(source, currentColor)
  // Pasted text reaches the reducer before validation. Bound retention in UTF-16 code units.
  lastInk = source.length <= MAX_SVG_BYTES ? { source, currentColor, single } : undefined
  return single
}

/**
 * Turn any artwork into one thick piece of glass, keeping its frame and pose.
 * Colourful artwork tints the glass itself. A one-ink icon has no colour to
 * give, so it becomes tinted glass, or white glass on a tinted plate.
 */
export function solidGlassPatch(state: Pick<StudioState, 'frame' | 'color'>, source: string): Partial<StudioState> {
  const patch = recipePatch(solidGlass)
  const single = singleInkForGlass(source, state.color)
  if (state.frame === 'none') return single ? { ...patch, metalUseSvgColor: null, metalColor: GLASS_TINT } : patch
  const plate = { ...patch, floor: 0.6, edge: 0.05 }
  return single
    ? { ...plate, metalUseSvgColor: null, metalTransmission: 0.3, metalRoughness: 0.15, baseColor: GLASS_TINT }
    : { ...plate, baseRoughness: 0.3 }
}

/** After an edit, fit the solid glass look to the new artwork unless it was customised. */
export function refitSolidGlass(before: StudioState, beforeSource: string, after: StudioState, source: string): StudioState {
  if (before.metal !== solidGlass.metal.preset) return after
  if (before.frame === after.frame && before.color === after.color && beforeSource === source) return after
  const worn = Object.entries(solidGlassPatch(before, beforeSource))
  const kept = worn.every(([key, value]) => before[key as keyof StudioState] === value && after[key as keyof StudioState] === value)
  return kept ? { ...after, ...solidGlassPatch(after, source) } : after
}

/** The Studio's starting state, or a gallery recipe such as `heart`. */
export function defaultState(sampleId = 'google'): StudioState {
  const sample = samples.find((item) => item.id === sampleId) ?? samples[0]
  const { locked, frame } = sample.options
  const state: StudioState = { ...INITIAL, artwork: recipeArtwork(sample.id), ...recipePatch(sample.options) }
  if (typeof locked === 'boolean') state.locked = locked
  if (typeof frame === 'string') state.frame = frame
  else if (frame) {
    state.frame = frame.shape ?? 'none'
    state.innerRing = frame.innerRing ?? 0
    state.framePadding = frame.padding ?? state.framePadding
  }
  return state
}

export const isSampleId = (id: string | null): id is string => id !== null && samples.some((sample) => sample.id === id)

type Labeled<T> = { value: T; label: string }

/** The options of every text-labelled Studio choice, in display order. */
export const labeledChoices = {
  mode: [{ value: 'auto', label: 'Auto' }, { value: 'cloisonne', label: 'Enamel & wire' }, { value: 'embossed', label: 'Solid metal' }],
  profile: [{ value: 'round', label: 'Round' }, { value: 'soft', label: 'Soft' }, { value: 'chamfer', label: 'Chamfer' }, { value: 'pillow', label: 'Pillow' }],
  toneMapping: [{ value: 'neutral', label: 'Neutral' }, { value: 'agx', label: 'Filmic' }, { value: 'aces', label: 'Punchy' }, { value: 'none', label: 'Raw' }],
  interaction: [{ value: 'drag', label: 'Drag to rotate' }, { value: 'tilt', label: 'Tilt on hover' }, { value: 'none', label: 'Static' }],
  idle: [{ value: 'none', label: 'Still' }, { value: 'float', label: 'Float' }, { value: 'shine', label: 'Shine' }],
} satisfies { [K in keyof StudioState]?: Array<Labeled<StudioState[K]>> }

const values = (list: Array<Labeled<string>>) => list.map((choice) => choice.value)
const choices: Partial<Record<keyof StudioState, readonly string[]>> = {
  mode: values(labeledChoices.mode),
  frame: frameChoices,
  metal: presetNames, enamel: presetNames, base: presetNames, accent: presetNames,
  profile: values(labeledChoices.profile),
  environment: environmentChoices,
  toneMapping: values(labeledChoices.toneMapping),
  interaction: values(labeledChoices.interaction),
  idle: values(labeledChoices.idle),
}
const rangeByKey: Partial<Record<keyof StudioState, RangeField>> = ranges
const colorKeys: Array<keyof StudioState> = ['metalColor', 'enamelColor', 'baseColor', 'accentColor', 'color', 'lockedColor']

/** Accept only known, bounded values from a saved draft (current or v1). */
export function restoreState(raw: unknown): StudioState {
  const state = defaultState()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return state
  const values = raw as Record<string, unknown>
  const next = state as unknown as Record<string, unknown>
  for (const key of Object.keys(INITIAL) as Array<keyof StudioState>) {
    const value = values[key]
    const range = rangeByKey[key]
    const options = choices[key]
    if (value === null && INITIAL[key] === null) next[key] = null
    else if (options && typeof value === 'string' && options.includes(value)) next[key] = value
    else if (range && typeof value === 'number' && Number.isFinite(value)) next[key] = Math.max(range.min, Math.min(range.max, value))
    else if (colorKeys.includes(key) && typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)) next[key] = value
    else if ((typeof INITIAL[key] === 'boolean' || key === 'metalUseSvgColor') && typeof value === 'boolean') next[key] = value
    else if ((key === 'custom' || key === 'customName') && typeof value === 'string' && value.length <= MAX_SVG_BYTES) next[key] = value
  }
  // v1 drafts stored a gallery recipe id in `sample` rather than an artwork id.
  const artwork = values.artwork ?? (values.sample === 'custom' ? 'custom' : typeof values.sample === 'string' ? recipeArtwork(values.sample) : undefined)
  if (artwork === 'custom' ? state.custom : isArtworkId(artwork)) state.artwork = artwork as StudioState['artwork']
  return state
}

export function readSavedDraft(storage: Storage): StudioState | null {
  const saved = [STORAGE_KEY, ...LEGACY_STORAGE_KEYS].map((key) => storage.getItem(key)).find((value) => value !== null)
  return saved ? restoreState(JSON.parse(saved)) : null
}

/** The value a preset-derived control shows when it has not been overridden. */
export function effectiveValue(state: StudioState, key: PresetKey): number | string | boolean {
  const own = state[key]
  if (own !== null) return own
  const slot = key.split(/[A-Z]/, 1)[0] as MaterialSlot
  const property = key.slice(slot.length).replace(/^./, (letter) => letter.toLowerCase()) as keyof MaterialSpec
  return resolveMaterial(state[slot], slot)[property] as number | string
}

/** Choosing a new preset clears the overrides that belonged to the old one. */
export function choosePreset(slot: MaterialSlot, preset: MaterialPreset): Partial<StudioState> {
  return Object.fromEntries([[slot, preset], ...presetKeys[slot].map((key) => [key, null])]) as Partial<StudioState>
}

export function isCustomized(state: StudioState, slot: MaterialSlot): boolean {
  return presetKeys[slot].some((key) => state[key] !== null)
}

export function validateSvg(source: string): string | null {
  const trimmed = source.trim()
  if (!trimmed) return 'Paste SVG markup or import an .svg file to see your badge.'
  if (new Blob([trimmed]).size > MAX_SVG_BYTES) return SVG_TOO_LARGE
  const parsed = new DOMParser().parseFromString(ensureNamespaces(trimmed), 'image/svg+xml')
  const root = parsed.documentElement
  if (parsed.querySelector('parsererror') || root.localName !== 'svg' || root.namespaceURI !== SVG_NS) {
    return 'This SVG could not be read. Check that it has a complete <svg>…</svg> element.'
  }
  return null
}

type Material = Record<string, unknown>
const material = (state: StudioState, slot: MaterialSlot): Material =>
  Object.fromEntries([
    ['preset', state[slot]],
    // badgecraft 0.4.0, which copied code may load, keeps SVG colours on these presets unless told otherwise.
    ...(state[`${slot}Color`] && materials[state[slot]].useSvgColor ? [['useSvgColor', false]] : []),
    ...presetKeys[slot].filter((key) => state[key] !== null).map((key) => [key.slice(slot.length).replace(/^./, (letter) => letter.toLowerCase()), state[key]]),
  ])

function frameOption(state: StudioState): BadgeOptions['frame'] {
  if (state.frame === 'none') return null
  const extra = { ...(state.innerRing ? { innerRing: state.innerRing } : {}), ...(state.framePadding !== INITIAL.framePadding ? { padding: state.framePadding } : {}) }
  return Object.keys(extra).length ? { shape: state.frame, ...extra } : state.frame
}

/** Badge options without the artwork. */
export function currentOptions(state: StudioState): Omit<BadgeOptions, 'svg'> {
  return {
    mode: state.mode,
    color: state.color,
    frame: frameOption(state),
    metal: material(state, 'metal'),
    enamel: material(state, 'enamel'),
    base: material(state, 'base'),
    accent: material(state, 'accent'),
    rim: state.rim,
    outline: state.outline ?? 'auto',
    fillHoles: state.fillHoles,
    relief: {
      depth: state.depth, floor: state.floor, enamelDome: state.enamelDome, thickness: state.thickness, profile: state.profile,
      bevel: state.bevel, edge: state.edge, enamelLevel: state.enamelLevel, domeWidth: state.domeWidth, smoothing: state.smoothing, ao: state.ao,
    },
    environment: state.environment,
    environmentRotation: state.environmentRotation,
    exposure: state.exposure,
    toneMapping: state.toneMapping,
    shadow: state.shadow,
    interaction: state.interaction,
    tiltMax: state.tiltMax,
    idle: state.idle,
    pose: { yaw: state.poseYaw, pitch: state.posePitch, roll: state.poseRoll },
    locked: state.locked,
    lockedColor: state.lockedColor,
  }
}

export type CodeFormat = 'react' | 'vue' | 'element' | 'html' | 'vanilla'
export const codeFormats: Array<{ id: CodeFormat; label: string; install: string | null; file: string }> = [
  { id: 'react', label: 'React', install: INSTALL, file: 'Award.tsx' },
  { id: 'vue', label: 'Vue', install: INSTALL, file: 'Award.vue' },
  { id: 'element', label: 'Web Component', install: INSTALL, file: 'award.html' },
  { id: 'html', label: 'Plain HTML', install: null, file: 'index.html' },
  { id: 'vanilla', label: 'JavaScript', install: INSTALL, file: 'award.js' },
]

/** Only the entries of a plain settings object that differ from their defaults. */
function changedKeys(value: unknown, defaults: unknown): Record<string, unknown> | undefined {
  const own = value as Record<string, unknown>
  const base = defaults as Record<string, unknown>
  const changed = Object.fromEntries(Object.entries(own).filter(([key, item]) => JSON.stringify(item) !== JSON.stringify(base[key])))
  return Object.keys(changed).length ? changed : undefined
}

function compact(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  const entries = Object.entries(value).map(([key, item]) => [key, compact(item)])
  return entries.length === 1 && entries[0][0] === 'preset' ? entries[0][1] : Object.fromEntries(entries)
}

// Escape HTML delimiters so pasted artwork cannot close a generated <script>.
const js = (value: unknown) => JSON.stringify(value, null, 2).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
/** Artwork as a readable template literal that is still safe inside <script>. */
const svgLiteral = (source: string) => `\`${source.trim().replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${').replace(/<\/(script)/gi, '<\\/$1')}\``

/** Working code for the chosen framework with only the non-default settings. */
export function generateCode(state: StudioState, source: string, format: CodeFormat): string {
  const options = currentOptions(state) as Record<string, unknown>
  const library = currentOptions({ ...INITIAL, interaction: defaults.interaction }) as Record<string, unknown>
  const config = Object.fromEntries(
    Object.entries(options)
      .map(([key, value]) => [key, key === 'relief' || key === 'pose' ? changedKeys(value, library[key]) : value] as const)
      .filter(([key, value]) => value !== undefined && JSON.stringify(value) !== JSON.stringify(library[key]))
      .map(([key, value]) => [key, compact(value)]),
  )
  // Size is set where the badge is used; 240 px is a starting point.
  const size = 240
  const vars = (suffix = '') => `const options = ${js(config)}${suffix}\n\nconst svg = ${svgLiteral(source)}`
  if (format === 'react') return `import { Badgecraft } from 'badgecraft/react'\n\n${vars(' as const')}\n\nexport default function Award() {\n  return <Badgecraft {...options} svg={svg} size={${size}} alt="Custom badge" />\n}\n`
  if (format === 'vue') return `<script setup>\nimport { Badgecraft } from 'badgecraft/vue'\n\n${vars()}\n</script>\n\n<template>\n  <Badgecraft v-bind="options" :svg="svg" :size="${size}" alt="Custom badge" />\n</template>\n`
  if (format === 'element' || format === 'html') {
    const module = format === 'html' ? CDN_ELEMENT : 'badgecraft/element'
    return `<badge-craft id="award" alt="Custom badge" style="width:${size}px;height:${size}px"></badge-craft>\n\n<script type="module">\nimport '${module}'\n\n${vars()}\n\ndocument.querySelector('#award').options = { ...options, svg }\n</script>\n`
  }
  return `import { Badgecraft } from 'badgecraft'\n\n${vars()}\n\n// HTML: <div id="award" aria-label="Custom badge" style="width:${size}px;height:${size}px"></div>\nconst badge = new Badgecraft(document.querySelector('#award'), { ...options, svg })\nawait badge.ready\n\n// When removing this view: badge.destroy()\n`
}
