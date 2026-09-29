import { environments, materials, type BadgeOptions, type FrameShape, type MaterialPreset, type ProfileShape } from 'metallic-badge'
import { samples } from './samples'
import { version } from '../package.json'

export type Field =
  | { kind: 'select'; key: string; label: string; options: string[]; value: string }
  | { kind: 'range'; key: string; label: string; min: number; max: number; step: number; value: number; preset?: true }
  | { kind: 'color'; key: string; label: string; value: string; preset?: true }
  | { kind: 'check'; key: string; label: string; value: boolean }
  | { kind: 'text'; key: string; label: string; value: string }
  | { kind: 'heading'; label: string }

const presetNames = Object.keys(materials) as MaterialPreset[]
export const fields: Field[] = [
  { kind: 'heading', label: 'Artwork' },
  { kind: 'select', key: 'sample', label: 'Starting point', options: [...samples.map((s) => s.id), 'custom'], value: 'rainbow' },
  { kind: 'text', key: 'custom', label: 'SVG source', value: '' },
  { kind: 'select', key: 'mode', label: 'Mode', options: ['auto', 'cloisonne', 'embossed'], value: 'auto' },
  { kind: 'select', key: 'frame', label: 'Frame', options: ['none', 'circle', 'hexagon', 'octagon', 'shield', 'square', 'diamond', 'star'], value: 'none' },
  { kind: 'range', key: 'innerRing', label: 'Inner ring', min: 0, max: 0.05, step: 0.002, value: 0 },
  { kind: 'heading', label: 'Metal' },
  { kind: 'select', key: 'metal', label: 'Preset', options: presetNames, value: 'gold' },
  { kind: 'range', key: 'metalRoughness', preset: true, label: 'Roughness', min: 0, max: 1, step: 0.01, value: 0 },
  { kind: 'range', key: 'metalBrushed', preset: true, label: 'Brushed', min: 0, max: 1, step: 0.01, value: 0 },
  { kind: 'range', key: 'metalIridescence', preset: true, label: 'Iridescence', min: 0, max: 1, step: 0.01, value: 0 },
  { kind: 'heading', label: 'Enamel' },
  { kind: 'select', key: 'enamel', label: 'Preset', options: presetNames, value: 'enamel' },
  { kind: 'range', key: 'enamelRoughness', preset: true, label: 'Roughness', min: 0, max: 1, step: 0.01, value: 0 },
  { kind: 'range', key: 'enamelClearcoat', preset: true, label: 'Clearcoat', min: 0, max: 1, step: 0.01, value: 0 },
  { kind: 'range', key: 'enamelMetalness', preset: true, label: 'Metalness', min: 0, max: 1, step: 0.01, value: 0 },
  { kind: 'range', key: 'enamelFlakes', preset: true, label: 'Flakes', min: 0, max: 1, step: 0.01, value: 0 },
  { kind: 'heading', label: 'Backplate & accent' },
  { kind: 'select', key: 'base', label: 'Base', options: presetNames, value: 'onyx' },
  { kind: 'color', key: 'baseColor', label: 'Base colour', value: '#191b20', preset: true },
  { kind: 'select', key: 'accent', label: 'Accent', options: presetNames, value: 'silver' },
  { kind: 'heading', label: 'Relief' },
  { kind: 'range', key: 'depth', label: 'Depth', min: 0.01, max: 0.12, step: 0.005, value: 0.05 },
  { kind: 'range', key: 'rim', label: 'Rim', min: 0, max: 0.08, step: 0.002, value: 0.03 },
  { kind: 'range', key: 'floor', label: 'Floor', min: 0, max: 0.8, step: 0.02, value: 0.3 },
  { kind: 'range', key: 'enamelDome', label: 'Enamel dome', min: -0.3, max: 0.4, step: 0.01, value: 0.12 },
  { kind: 'range', key: 'thickness', label: 'Thickness', min: 0, max: 0.08, step: 0.002, value: 0.03 },
  { kind: 'select', key: 'profile', label: 'Wire profile', options: ['round', 'soft', 'chamfer'], value: 'round' },
  { kind: 'range', key: 'ao', label: 'Occlusion', min: 0, max: 1, step: 0.01, value: 0.45 },
  { kind: 'heading', label: 'Lighting' },
  { kind: 'select', key: 'environment', label: 'Environment', options: Object.keys(environments), value: 'studio' },
  { kind: 'range', key: 'environmentRotation', label: 'Rotation', min: -180, max: 180, step: 1, value: 0 },
  { kind: 'range', key: 'exposure', label: 'Exposure', min: 0.2, max: 3, step: 0.01, value: 1 },
  { kind: 'select', key: 'toneMapping', label: 'Tone mapping', options: ['neutral', 'aces', 'agx', 'none'], value: 'neutral' },
  { kind: 'range', key: 'shadow', label: 'Shadow', min: 0, max: 1, step: 0.01, value: 0.35 },
  { kind: 'heading', label: 'Motion' },
  { kind: 'select', key: 'interaction', label: 'Interaction', options: ['drag', 'tilt', 'none'], value: 'drag' },
  { kind: 'select', key: 'idle', label: 'Idle', options: ['none', 'float', 'shine'], value: 'none' },
  { kind: 'range', key: 'poseYaw', label: 'Pose yaw', min: -45, max: 45, step: 1, value: -8 },
  { kind: 'range', key: 'posePitch', label: 'Pose pitch', min: -45, max: 45, step: 1, value: -5 },
  { kind: 'check', key: 'locked', label: 'Locked', value: false },
]

export type StudioState = Record<string, string | number | boolean | null>
export type CodeFormat = 'react' | 'vue' | 'element' | 'vanilla' | 'html'
export const STORAGE_KEY = 'metallic-badge.studio.v1'
export const MAX_SVG_BYTES = 1024 * 1024

export function defaultState(sampleId = 'rainbow'): StudioState {
  const state: StudioState = {}
  for (const field of fields) {
    if (field.kind !== 'heading') state[field.key] = 'preset' in field && field.preset ? null : field.value
  }
  const sample = samples.find((item) => item.id === sampleId) ?? samples[0]
  state.sample = sample.id
  for (const key of ['metal', 'enamel', 'base', 'accent', 'locked'] as const) {
    const value = sample.options[key]
    if (typeof value === 'string' || typeof value === 'boolean') state[key] = value
  }
  const frame = sample.options.frame
  if (typeof frame === 'string') state.frame = frame
  else if (frame) {
    state.frame = frame.shape ?? 'none'
    state.innerRing = frame.innerRing ?? 0
  }
  return state
}

/** Accept only known, bounded fields from a saved draft. */
export function restoreState(raw: unknown): StudioState {
  const state = defaultState()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return state
  const values = raw as Record<string, unknown>
  for (const field of fields) {
    if (field.kind === 'heading') continue
    const value = values[field.key]
    if (value === null && 'preset' in field && field.preset) state[field.key] = null
    else if (field.kind === 'select' && typeof value === 'string' && field.options.includes(value)) state[field.key] = value
    else if (field.kind === 'range' && typeof value === 'number' && Number.isFinite(value)) state[field.key] = Math.max(field.min, Math.min(field.max, value))
    else if (field.kind === 'color' && typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)) state[field.key] = value
    else if (field.kind === 'check' && typeof value === 'boolean') state[field.key] = value
    else if (field.kind === 'text' && typeof value === 'string' && value.length <= MAX_SVG_BYTES) state[field.key] = value
  }
  return state
}

export function presetValue(state: StudioState, key: string): number | string {
  const slot = key.startsWith('metal') ? 'metal' : key.startsWith('enamel') ? 'enamel' : 'base'
  const property = key.slice(slot.length).replace(/^./, (letter) => letter.toLowerCase())
  const material = materials[state[slot] as MaterialPreset] as Record<string, unknown>
  return material[property] as number | string ?? (property === 'roughness' ? 0.4 : property === 'color' ? '#ffffff' : 0)
}

export function currentOptions(state: StudioState): BadgeOptions {
  const sample = samples.find((item) => item.id === state.sample) ?? samples[0]
  const material = (slot: string, properties: string[]) => Object.fromEntries([
    ['preset', state[slot]],
    ...properties.filter((key) => state[key] !== null).map((key) => [key.slice(slot.length).replace(/^./, (letter) => letter.toLowerCase()), state[key]]),
  ])
  return {
    svg: state.sample === 'custom' ? String(state.custom) : sample.options.svg,
    mode: state.mode as BadgeOptions['mode'],
    frame: state.frame === 'none' ? null : state.innerRing ? { shape: state.frame as FrameShape, innerRing: Number(state.innerRing) } : state.frame as FrameShape,
    metal: material('metal', ['metalRoughness', 'metalBrushed', 'metalIridescence']),
    enamel: material('enamel', ['enamelRoughness', 'enamelClearcoat', 'enamelMetalness', 'enamelFlakes']),
    base: material('base', ['baseColor']),
    accent: state.accent as MaterialPreset,
    rim: Number(state.rim),
    relief: {
      depth: Number(state.depth), floor: Number(state.floor), enamelDome: Number(state.enamelDome),
      thickness: Number(state.thickness), profile: state.profile as ProfileShape, ao: Number(state.ao),
    },
    environment: state.environment as BadgeOptions['environment'],
    environmentRotation: Number(state.environmentRotation), exposure: Number(state.exposure),
    toneMapping: state.toneMapping as BadgeOptions['toneMapping'], shadow: Number(state.shadow),
    interaction: state.interaction as BadgeOptions['interaction'], idle: state.idle as BadgeOptions['idle'],
    pose: { yaw: Number(state.poseYaw), pitch: Number(state.posePitch) }, locked: Boolean(state.locked),
  }
}

function compact(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  const entries = Object.entries(value).map(([key, item]) => [key, compact(item)])
  return entries.length === 1 && entries[0][0] === 'preset' ? entries[0][1] : Object.fromEntries(entries)
}

// Escape HTML delimiters so pasted artwork cannot close a generated <script>.
const js = (value: unknown) => JSON.stringify(value, null, 2).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

export function generateCode(options: BadgeOptions, source: string, format: CodeFormat): string {
  const { svg: _svg, ...rest } = options
  const defaults = { ...currentOptions(defaultState()), interaction: 'tilt' }
  const config = Object.fromEntries(Object.entries(rest).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(defaults[key as keyof BadgeOptions])).map(([key, value]) => [key, compact(value)]))
  const vars = `const options = ${js(config)}\nconst svg = ${js(source)}`
  if (format === 'react') return `import { MetallicBadge } from 'metallic-badge/react'\n\n${vars}\n\nexport default function Award() {\n  return <MetallicBadge {...options} svg={svg} size={240} alt="Custom badge" />\n}`.replace(`const options = ${js(config)}`, `const options = ${js(config)} as const`)
  if (format === 'vue') return `<script setup>\nimport { MetallicBadge } from 'metallic-badge/vue'\n\n${vars}\n</script>\n\n<template>\n  <MetallicBadge v-bind="options" :svg="svg" :size="240" alt="Custom badge" />\n</template>`
  if (format === 'element' || format === 'html') {
    const module = format === 'html' ? `https://cdn.jsdelivr.net/npm/metallic-badge@${version}/dist/element.js` : 'metallic-badge/element'
    return `<metallic-badge id="award" alt="Custom badge" style="width:240px;height:240px"></metallic-badge>\n\n<script type="module">\nimport '${module}'\n\n${vars}\ndocument.querySelector('#award').options = { ...options, svg }\n</script>`
  }
  return `import { MetallicBadge } from 'metallic-badge'\n\n${vars}\n\n// HTML: <div id="award" aria-label="Custom badge" style="width:240px;height:240px"></div>\nconst badge = new MetallicBadge(document.querySelector('#award'), { ...options, svg })\nawait badge.ready\n\n// When removing this view: badge.destroy()`
}
