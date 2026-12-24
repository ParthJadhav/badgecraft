import { environments, framePaths, materials, type EnvironmentPreset, type FrameShape, type MaterialPreset } from 'badgecraft'

export const presetNames = Object.keys(materials) as MaterialPreset[]

const words: Partial<Record<string, string>> = { 'black-chrome': 'Black chrome', 'matte-enamel': 'Matte enamel', candy: 'Candy', holographic: 'Holo' }
/** `rose-gold` → `Rose gold`. */
export const label = (name: string) => words[name] ?? (name.charAt(0).toUpperCase() + name.slice(1)).replace(/-/g, ' ')

export const metalChoices: MaterialPreset[] = ['gold', 'rose-gold', 'white-gold', 'silver', 'platinum', 'chrome', 'copper', 'bronze', 'brass', 'titanium', 'gunmetal', 'black-chrome', 'matte-gold', 'brushed-gold', 'brushed-silver', 'glass']
export const enamelChoices: MaterialPreset[] = ['enamel', 'matte-enamel', 'candy', 'glitter', 'pearl', 'holographic', 'glass']
export const baseChoices: MaterialPreset[] = ['onyx', 'obsidian', 'gunmetal', 'enamel', 'pearl', 'silver', 'gold', 'glass']
export const accentChoices: MaterialPreset[] = ['silver', 'gold', 'rose-gold', 'candy', 'enamel', 'chrome', 'black-chrome', 'glass']

/** Keep a restored, off-list value visible and selected. */
export const withCurrent = (choices: MaterialPreset[], current: MaterialPreset) => (choices.includes(current) ? choices : [...choices, current])

const artworkColors = 'conic-gradient(from 200deg, #ff5d73, #ffb347, #c7f35b, #3fd6c6, #6e8bff, #ff5d73)'

/** A small CSS rendering of a material, used for swatches. */
export function swatch(name: MaterialPreset): string {
  const material = materials[name]
  const tint = material.color ?? '#ffffff'
  if (name === 'holographic') return 'conic-gradient(from 45deg, #f9d6ff, #bfe8ff, #d9ffd6, #fff3c4, #ffd1dc, #f9d6ff)'
  if (name === 'glass') return 'radial-gradient(ellipse at 30% 22%, #fff 3%, transparent 26%), radial-gradient(circle at 50% 50%, #ffffff14 50%, #eef1f5 63%, #6c7077 68%, #fff 72%), linear-gradient(145deg, #c9cdd3, #4b4f57 54%, #dfe3e8)'
  if (name === 'pearl') return 'radial-gradient(circle at 32% 28%, #ffffff, #f4eee6 40%, #d9d0e6 75%, #bfc9dc)'
  if (material.useSvgColor) {
    const sheen = material.flakes ? 'radial-gradient(circle at 30% 30%, #fff8 0 1px, transparent 2px) 0 0/6px 6px, ' : ''
    const gloss = (material.roughness ?? 0.4) < 0.4 ? 'radial-gradient(circle at 32% 26%, #ffffffb0, transparent 38%), ' : ''
    // Metallic paint deepens towards the edge; a matte coat veils the colours evenly.
    const depth = (material.metalness ?? 0) > 0.5 ? 'radial-gradient(circle at 40% 34%, transparent 30%, #0000008c 100%), ' : ''
    const veil = (material.roughness ?? 0.4) > 0.5 ? 'linear-gradient(#ffffff3d, #ffffff3d), ' : ''
    return `${sheen}${gloss}${depth}${veil}${artworkColors}`
  }
  if ((material.metalness ?? 0) >= 1) {
    const brushed = material.brushed ? 'repeating-radial-gradient(circle, #00000033 0 1px, transparent 1px 3px), ' : ''
    const highlight = (material.roughness ?? 0.4) > 0.4 ? `color-mix(in oklab, ${tint}, #fff 40%)` : '#ffffff'
    return `${brushed}radial-gradient(circle at 32% 26%, ${highlight} 0, ${tint} 30%, color-mix(in oklab, ${tint}, #000 45%) 78%, color-mix(in oklab, ${tint}, #fff 10%) 100%)`
  }
  return `radial-gradient(circle at 32% 26%, color-mix(in oklab, ${tint}, #fff 35%) 0, ${tint} 45%, color-mix(in oklab, ${tint}, #000 30%) 100%)`
}

export const frameChoices: Array<FrameShape | 'none'> = ['none', ...(Object.keys(framePaths) as FrameShape[])]
export const environmentChoices = Object.keys(environments) as EnvironmentPreset[]
export const environmentSwatch: Record<EnvironmentPreset, string> = {
  studio: 'linear-gradient(180deg, #8a909b, #22252c 60%, #111217)',
  soft: 'linear-gradient(180deg, #d9dbe0, #8a8c91 60%, #3a3a3d)',
  sunset: 'linear-gradient(180deg, #ffb27a, #b8536b 55%, #2a1830)',
  night: 'linear-gradient(180deg, #33446b, #11172a 60%, #06070c)',
  neon: 'linear-gradient(135deg, #ff3fa4, #5a2bff 50%, #00d4ff)',
}
