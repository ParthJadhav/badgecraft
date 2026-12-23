import type { Material, MaterialInput, MaterialPreset, MaterialSlot } from './types'
import { clamp, withoutUndefined } from './util'

export type ResolvedMaterial = Required<Material>

const BASE: ResolvedMaterial = {
  color: '#ffffff',
  useSvgColor: false,
  metalness: 0,
  roughness: 0.4,
  clearcoat: 0,
  clearcoatRoughness: 0.05,
  transmission: 0,
  ior: 1.5,
  iridescence: 0,
  iridescenceThickness: 450,
  flakes: 0,
  flakeScale: 220,
  brushed: 0,
  brushDirection: 'circular',
  emissive: 0,
}

const metal = (color: string, roughness: number, extra: Material = {}): Material => ({
  color,
  metalness: 1,
  roughness,
  ...extra,
})

/** Built-in materials. Metal colours are artist-tuned sRGB approximations of measured F0 values. */
export const materials: Record<MaterialPreset, Material> = {
  gold: metal('#f7dc8f', 0.24),
  'rose-gold': metal('#f6b99c', 0.22),
  'white-gold': metal('#efe7d2', 0.2),
  'matte-gold': metal('#f0d284', 0.48),
  'brushed-gold': metal('#f7dc8f', 0.34, { brushed: 0.7, brushDirection: 'circular' }),
  silver: metal('#f1f0ee', 0.24),
  'brushed-silver': metal('#e9e9ea', 0.3, { brushed: 0.7, brushDirection: 'circular' }),
  platinum: metal('#d8d3cb', 0.22),
  chrome: metal('#e6e9ec', 0.04),
  copper: metal('#f2a27c', 0.24),
  bronze: metal('#d69a5c', 0.32),
  brass: metal('#e9c46f', 0.26),
  titanium: metal('#b9b2a9', 0.3),
  gunmetal: metal('#6b6d73', 0.28),
  'black-chrome': metal('#3c3d42', 0.1),
  enamel: { useSvgColor: true, metalness: 0, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.09 },
  'matte-enamel': { useSvgColor: true, metalness: 0, roughness: 0.62, clearcoat: 0.15, clearcoatRoughness: 0.4 },
  candy: { useSvgColor: true, metalness: 0.85, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04 },
  glass: { metalness: 0, roughness: 0.03, transmission: 1, ior: 1.52 },
  glitter: {
    useSvgColor: true,
    metalness: 0.2,
    roughness: 0.35,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    flakes: 0.9,
    flakeScale: 260,
  },
  pearl: {
    color: '#f4eee6',
    metalness: 0.15,
    roughness: 0.28,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    iridescence: 0.7,
    iridescenceThickness: 560,
  },
  holographic: metal('#f2f2f4', 0.18, { iridescence: 1, iridescenceThickness: 420, flakes: 0.4 }),
  onyx: { color: '#191b20', metalness: 0, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.1 },
  obsidian: { color: '#0e0e10', metalness: 0, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.03 },
}

const defaultSlotMaterials: Record<MaterialSlot, MaterialInput> = {
  metal: 'gold',
  enamel: 'enamel',
  base: 'onyx',
  accent: 'silver',
}

export function resolveMaterial(input: MaterialInput | undefined, slot: MaterialSlot): ResolvedMaterial {
  const value = input ?? defaultSlotMaterials[slot]
  let spec: Material
  if (typeof value === 'string') {
    spec = materials[value as MaterialPreset] ?? materials[defaultSlotMaterials[slot] as MaterialPreset]
  } else {
    const { preset, ...rest } = value
    spec = { ...(preset ? materials[preset] : {}), ...withoutUndefined(rest) }
    // A chosen color must not lose to the preset's SVG colors.
    if (rest.color && rest.useSvgColor === undefined) spec.useSvgColor = false
  }
  const out: ResolvedMaterial = { ...BASE, ...withoutUndefined(spec) }
  const ranges = {
    metalness: [0, 1], roughness: [0, 1], clearcoat: [0, 1], clearcoatRoughness: [0, 1],
    transmission: [0, 1], ior: [1, 3], iridescence: [0, 1], iridescenceThickness: [100, 1200],
    flakes: [0, 1], flakeScale: [1, 10000], brushed: [0, 1], emissive: [0, 1],
  } as const
  for (const key of Object.keys(ranges) as (keyof typeof ranges)[]) {
    const [lo, hi] = ranges[key]
    out[key] = Number.isFinite(out[key]) ? clamp(out[key], lo, hi) : BASE[key]
  }
  if (spec.useSvgColor === undefined && slot === 'enamel' && !spec.color) out.useSvgColor = true
  return out
}
