import { environments, materials, MetallicBadge, type BadgeOptions, type MaterialPreset } from 'metallic-badge'
import { samples } from './samples'

type Field =
  | { kind: 'select'; key: string; label: string; options: string[]; value: string }
  | { kind: 'range'; key: string; label: string; min: number; max: number; step: number; value: number; preset?: true }
  | { kind: 'color'; key: string; label: string; value: string }
  | { kind: 'check'; key: string; label: string; value: boolean }
  | { kind: 'text'; key: string; label: string; value: string }
  | { kind: 'heading'; label: string }

const presetNames = Object.keys(materials) as MaterialPreset[]
const fields: Field[] = [
  { kind: 'heading', label: 'Artwork' },
  { kind: 'select', key: 'sample', label: 'Sample', options: [...samples.map((s) => s.id), 'custom'], value: 'rainbow' },
  { kind: 'text', key: 'custom', label: 'Paste SVG', value: '' },
  { kind: 'select', key: 'mode', label: 'Mode', options: ['auto', 'cloisonne', 'embossed'], value: 'auto' },
  { kind: 'select', key: 'frame', label: 'Frame', options: ['none', 'circle', 'hexagon', 'octagon', 'shield', 'square', 'diamond', 'star'], value: 'none' },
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
  { kind: 'color', key: 'baseColor', label: 'Base colour', value: '#2b2825' },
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

const state: Record<string, string | number | boolean> = {}
const panel = document.getElementById('panel') as HTMLFormElement
for (const f of fields) {
  if (f.kind === 'heading') {
    const h = document.createElement('h3')
    h.textContent = f.label
    panel.appendChild(h)
    continue
  }
  state[f.key] = f.value
  const row = document.createElement('label')
  row.className = 'row'
  const name = document.createElement('span')
  name.textContent = f.label
  const out = document.createElement('span')
  let input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
  if (f.kind === 'select') {
    input = document.createElement('select')
    for (const o of f.options) input.append(new Option(o, o, o === f.value, o === f.value))
  } else if (f.kind === 'text') {
    input = document.createElement('textarea')
    input.placeholder = '<svg …>'
    row.style.gridTemplateColumns = '110px 1fr'
  } else {
    input = document.createElement('input')
    input.type = f.kind === 'range' ? 'range' : f.kind === 'color' ? 'color' : 'checkbox'
    if (f.kind === 'range') {
      Object.assign(input, { min: f.min, max: f.max, step: f.step, value: String(f.preset ? f.min : f.value) })
      out.textContent = f.preset ? 'preset' : String(f.value)
      if (f.preset) state[f.key] = NaN
    } else if (f.kind === 'color') input.value = f.value
    else (input as HTMLInputElement).checked = f.value
  }
  input.name = f.key
  input.addEventListener('input', () => {
    state[f.key] =
      f.kind === 'range' ? Number(input.value) : f.kind === 'check' ? (input as HTMLInputElement).checked : input.value
    if (f.kind === 'range') out.textContent = String(input.value)
    if (f.key === 'custom' && input.value.trim()) {
      state.sample = 'custom'
      ;(panel.elements.namedItem('sample') as HTMLSelectElement).value = 'custom'
    }
    apply()
  })
  row.append(name, input)
  if (f.kind !== 'text') row.append(out)
  panel.appendChild(row)
}

const set = (v: number | string | boolean) => (typeof v === 'number' && Number.isNaN(v) ? undefined : v)

function currentOptions(): BadgeOptions {
  const sample = samples.find((s) => s.id === state.sample)
  const svg = state.sample === 'custom' && String(state.custom).trim() ? String(state.custom) : sample?.options.svg ?? '/svgs/rainbow.svg'
  return {
    svg,
    mode: state.mode as BadgeOptions['mode'],
    frame: state.frame === 'none' ? null : (state.frame as BadgeOptions['frame']),
    metal: {
      preset: state.metal as MaterialPreset,
      roughness: set(state.metalRoughness) as number | undefined,
      brushed: set(state.metalBrushed) as number | undefined,
      iridescence: set(state.metalIridescence) as number | undefined,
    },
    enamel: {
      preset: state.enamel as MaterialPreset,
      roughness: set(state.enamelRoughness) as number | undefined,
      clearcoat: set(state.enamelClearcoat) as number | undefined,
      metalness: set(state.enamelMetalness) as number | undefined,
      flakes: set(state.enamelFlakes) as number | undefined,
    },
    base: { preset: state.base as MaterialPreset, color: state.baseColor as string },
    accent: state.accent as MaterialPreset,
    rim: state.rim as number,
    relief: {
      depth: state.depth as number,
      floor: state.floor as number,
      enamelDome: state.enamelDome as number,
      thickness: state.thickness as number,
      profile: state.profile as 'round',
      ao: state.ao as number,
    },
    environment: state.environment as BadgeOptions['environment'],
    environmentRotation: state.environmentRotation as number,
    exposure: state.exposure as number,
    toneMapping: state.toneMapping as BadgeOptions['toneMapping'],
    shadow: state.shadow as number,
    interaction: state.interaction as BadgeOptions['interaction'],
    idle: state.idle as BadgeOptions['idle'],
    pose: { yaw: state.poseYaw as number, pitch: state.posePitch as number },
    locked: state.locked as boolean,
  }
}

const strip = (v: unknown): unknown => {
  if (Array.isArray(v) || v === null || typeof v !== 'object') return v
  const o = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, strip(x)]))
  return Object.keys(o).length === 1 && 'preset' in o ? o.preset : o
}

const hero = new MetallicBadge(document.getElementById('hero')!, { ...currentOptions(), onError: (e) => console.error(e) })
const code = document.getElementById('code')!

function apply() {
  const options = currentOptions()
  hero.setOptions({ ...options, onError: (e) => console.error(e) })
  const shown = strip({ ...options, svg: typeof options.svg === 'string' && options.svg.startsWith('<') ? '<svg …>' : options.svg }) as Record<string, unknown>
  const props = Object.entries(shown)
    .map(([k, v]) => (typeof v === 'string' ? `  ${k}="${v}"` : `  ${k}={${JSON.stringify(v)}}`))
    .join('\n')
  code.textContent = `<MetallicBadge\n${props}\n/>`
}

apply()
hero.ready.then(() => ((window as unknown as { __ready: boolean }).__ready = true))
document.getElementById('spin')!.addEventListener('click', () => hero.spin())
document.getElementById('glint')!.addEventListener('click', () => hero.glint())
document.getElementById('png')!.addEventListener('click', async () => {
  const blob = await hero.toBlob()
  if (!blob) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'badge.png'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
})
