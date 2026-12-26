import { resolveEnvironment, type ResolvedEnvironment, type ResolvedLight, type ResolvedProceduralEnvironment } from './environment'
import { resolveMaterial, type ResolvedMaterial } from './materials'
import { profileKinds, type BakeParams } from './bake/bake'
import { toneMappingCodes } from './render/shaders'
import { framePaths } from './svg/frames'
import type { PrepareOptions, ResolvedFrame } from './svg/prepare'
import type { BadgeMode, BadgeOptions, FrameOptions, IdleAnimation, Interaction, ToneMapping } from './types'
import { clamp, finiteOr, stableStringify, withoutUndefined } from './util'

export const defaults = {
  mode: 'auto' as BadgeMode,
  color: '#ffffff',
  rim: 0.03,
  outline: 'auto' as const,
  autoOutline: 0.012,
  fillHoles: true,
  relief: {
    depth: 0.05,
    thickness: 0.03,
    floor: 0.3,
    profile: 'round' as const,
    bevel: 0.02,
    edge: 0.014,
    enamelLevel: 0.16,
    enamelDome: 0.12,
    domeWidth: 0.05,
    smoothing: 0.9,
    ao: 0.45,
  },
  exposure: 1,
  toneMapping: 'neutral' as ToneMapping,
  interaction: 'tilt' as Interaction,
  tiltMax: 18,
  pose: { pitch: -5, yaw: -8, roll: 0 },
  idle: 'none' as IdleAnimation,
  lockedColor: '#3a3a3c',
  shadow: 0.35,
  padding: 0.06,
}

/** Width and height in CSS pixels of a badge whose host has no size of its own. */
export const DEFAULT_SIZE = 160

/** The library's frame inset when `frame.padding` is not set. */
const FRAME_PADDING = 0.22

/** Options that change the baked relief maps (expensive): the SVG stage's input and the bake's. */
export interface BakeSettings {
  prepare: PrepareOptions
  params: BakeParams
}

/** Options applied at draw time (cheap). */
export interface RenderSettings {
  materials: [ResolvedMaterial, ResolvedMaterial, ResolvedMaterial, ResolvedMaterial]
  environment: ResolvedEnvironment
  envRotation: number
  pillowDepth: number | null
  thickness: number
  edge: number
  ao: number
  exposure: number
  toneMapping: number
  interaction: Interaction
  tiltMax: number
  pose: { pitch: number; yaw: number; roll: number }
  idle: IdleAnimation
  locked: boolean
  lockedColor: string
  shadow: number
  padding: number
}

export interface Resolved {
  bake: BakeSettings
  bakeKey: string
  render: RenderSettings
  renderKey: string
  quality: 'auto' | number
}

function resolveFrame(input: BadgeOptions['frame']): ResolvedFrame | null {
  if (input == null) return null
  const frame: FrameOptions = typeof input === 'string' ? { shape: input } : input
  const shape = frame.shape ?? 'circle'
  return {
    path: frame.path ?? (Object.prototype.hasOwnProperty.call(framePaths, shape) ? framePaths[shape] : framePaths.circle),
    padding: finiteOr(frame.padding, FRAME_PADDING, 0, 0.45),
    innerRing: finiteOr(frame.innerRing, 0, 0, 0.3),
    material: frame.material ?? 'base',
  }
}

export function resolvePose(pose: BadgeOptions['pose']): RenderSettings['pose'] {
  return {
    pitch: finiteOr(pose?.pitch, defaults.pose.pitch, -89, 89),
    yaw: finiteOr(pose?.yaw, defaults.pose.yaw, -180, 180),
    roll: finiteOr(pose?.roll, defaults.pose.roll, -180, 180),
  }
}

// Cache the sorted field names of a normalized record, never its values.
// On a different shape use stableStringify, including for material metadata.
function recordKey<T extends object>(
  children: { [K in keyof T]?: (value: T[K]) => string } = {},
  example?: T,
) {
  const describe = (keys: string[]) => ({
    order: keys,
    fields: (keys.slice().sort() as (keyof T)[]).map(name => ({
      name,
      prefix: JSON.stringify(name) + ':',
      encode: Object.prototype.hasOwnProperty.call(children, name) ? children[name]! : stableStringify,
    })),
  })
  let shape = example && describe(Object.keys(example))
  return (record: T): string => {
    const keys = Object.keys(record)
    const { order, fields } = shape ??= describe(keys)
    if (keys.length !== order.length) return stableStringify(record)
    for (let i = 0; i < keys.length; i++) if (keys[i] !== order[i]) return stableStringify(record)

    let out = '{'
    for (const { name, prefix, encode } of fields) {
      const value = record[name]
      if (value === undefined || typeof value === 'function') continue
      if (out.length > 1) out += ','
      out += prefix + encode(value)
    }
    return out + '}'
  }
}

const bakeKey = recordKey<BakeSettings>({ prepare: recordKey<PrepareOptions>(), params: recordKey<BakeParams>() })
// Seed with the library's fields so the first caller cannot pin arbitrary metadata.
const materialKey = recordKey({}, resolveMaterial({}, 'metal'))
const lightKey = recordKey<ResolvedLight>()
const proceduralKey = recordKey<ResolvedProceduralEnvironment>({
  lights: lights => `[${lights.map(lightKey).join(',')}]`,
})
const environmentKey = recordKey<ResolvedEnvironment>({
  spec: (spec: ResolvedEnvironment['spec']) => 'lights' in spec ? proceduralKey(spec) : stableStringify(spec),
})
const renderKey = recordKey<RenderSettings>({
  materials: materials => `[${materials.map(materialKey).join(',')}]`,
  environment: environmentKey,
  pose: recordKey<RenderSettings['pose']>(),
})

export function resolveOptions(o: BadgeOptions): Resolved {
  const r = { ...defaults.relief, ...withoutUndefined(o.relief ?? {}) }
  const profile = profileKinds[r.profile] ?? 0
  const depth = finiteOr(r.depth, defaults.relief.depth, 0.001, 0.5)
  // Pillow skips wire sizing and uses the full depth at draw time. Give its
  // identical maps one bake key, including across badges with different depths.
  const pillow = profile === profileKinds.pillow
  const bake: BakeSettings = {
    prepare: {
      mode: o.mode ?? defaults.mode,
      color: o.color ?? defaults.color,
      frame: resolveFrame(o.frame),
      outline: o.outline === undefined || o.outline === 'auto' ? 'auto' : finiteOr(o.outline, 0, 0, 0.3),
      strokeColors: resolveMaterial(o.metal, 'metal').useSvgColor,
    },
    params: {
      depth: pillow ? defaults.relief.depth : depth,
      rim: finiteOr(o.rim, defaults.rim, 0, 0.3),
      fillHoles: o.fillHoles ?? defaults.fillHoles,
      floor: finiteOr(r.floor, defaults.relief.floor, 0, 0.95),
      profile,
      bevel: finiteOr(r.bevel, defaults.relief.bevel, 0.001, 0.5),
      edge: finiteOr(r.edge, defaults.relief.edge, 0.001, 0.2),
      enamelLevel: finiteOr(r.enamelLevel, defaults.relief.enamelLevel, 0, 1),
      enamelDome: finiteOr(r.enamelDome, defaults.relief.enamelDome, -1, 1),
      domeWidth: finiteOr(r.domeWidth, defaults.relief.domeWidth, 0.001, 0.5),
      smoothing: finiteOr(r.smoothing, defaults.relief.smoothing, 0, 8),
    },
  }

  const render: RenderSettings = {
    materials: [
      resolveMaterial(o.metal, 'metal'),
      resolveMaterial(o.enamel, 'enamel'),
      resolveMaterial(o.base, 'base'),
      resolveMaterial(o.accent, 'accent'),
    ],
    environment: resolveEnvironment(o.environment),
    envRotation: ((finiteOr(o.environmentRotation, 0) % 360) * Math.PI) / 180,
    pillowDepth: pillow ? depth : null,
    thickness: finiteOr(r.thickness, defaults.relief.thickness, 0, 0.5),
    edge: bake.params.edge,
    ao: finiteOr(r.ao, defaults.relief.ao, 0, 1),
    exposure: finiteOr(o.exposure, defaults.exposure, 0, 16),
    toneMapping: toneMappingCodes[o.toneMapping ?? defaults.toneMapping] ?? 0,
    interaction: o.interaction ?? defaults.interaction,
    tiltMax: finiteOr(o.tiltMax, defaults.tiltMax, 0, 80),
    pose: resolvePose(o.pose),
    idle: o.idle ?? defaults.idle,
    locked: !!o.locked,
    lockedColor: o.lockedColor ?? defaults.lockedColor,
    shadow: finiteOr(o.shadow, defaults.shadow, 0, 1),
    padding: finiteOr(o.padding, defaults.padding, 0, 0.4),
  }

  const quality = typeof o.quality !== 'number' || !Number.isFinite(o.quality) ? 'auto' : clamp(Math.round(o.quality), 64, 2048)
  return {
    bake,
    bakeKey: bakeKey(bake),
    render,
    // Compare large image URLs separately in setOptions.
    renderKey: render.environment.kind === 'image' ? stableStringify({ ...render, environment: undefined }) : renderKey(render),
    quality,
  }
}
