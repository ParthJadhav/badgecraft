import { resolveEnvironment, type ResolvedEnvironment } from './environment'
import { resolveMaterial, type ResolvedMaterial } from './materials'
import type { BadgeMode, BadgeOptions, FrameOptions, IdleAnimation, Interaction, ToneMapping } from './types'
import { clamp, stableStringify } from './util'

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

const PROFILE = { round: 0, soft: 1, chamfer: 2 } as const
const TONE = { neutral: 0, aces: 1, agx: 2, none: 3 } as const

/** Options that change the baked relief maps (expensive). */
export interface BakeSettings {
  depth: number
  mode: BadgeMode
  color: string
  frame: FrameOptions | null
  rim: number
  outline: number | 'auto'
  autoOutline: number
  fillHoles: boolean
  floor: number
  profile: number
  bevel: number
  edge: number
  enamelLevel: number
  enamelDome: number
  domeWidth: number
  smoothing: number
}

/** Options applied at draw time (cheap). */
export interface RenderSettings {
  materials: [ResolvedMaterial, ResolvedMaterial, ResolvedMaterial, ResolvedMaterial]
  environment: ResolvedEnvironment
  envRotation: number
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

const num = (v: number | undefined, fallback: number, lo = -Infinity, hi = Infinity) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback

export function resolveOptions(o: BadgeOptions): Resolved {
  const r = { ...defaults.relief, ...stripUndefined(o.relief ?? {}) }
  const frame: FrameOptions | null =
    o.frame == null ? null : typeof o.frame === 'string' ? { shape: o.frame } : { shape: 'circle', ...o.frame }

  if (frame) {
    frame.padding = num(frame.padding, 0.22, 0, 0.45)
    frame.innerRing = num(frame.innerRing, 0, 0, 0.3)
  }

  const bake: BakeSettings = {
    depth: num(r.depth, defaults.relief.depth, 0.001, 0.5),
    mode: o.mode ?? defaults.mode,
    color: o.color ?? defaults.color,
    frame,
    rim: num(o.rim, defaults.rim, 0, 0.3),
    outline: o.outline === undefined || o.outline === 'auto' ? 'auto' : num(o.outline, 0, 0, 0.3),
    autoOutline: defaults.autoOutline,
    fillHoles: o.fillHoles ?? defaults.fillHoles,
    floor: num(r.floor, defaults.relief.floor, 0, 0.95),
    profile: PROFILE[r.profile] ?? 0,
    bevel: num(r.bevel, defaults.relief.bevel, 0.001, 0.5),
    edge: num(r.edge, defaults.relief.edge, 0.001, 0.2),
    enamelLevel: num(r.enamelLevel, defaults.relief.enamelLevel, 0, 1),
    enamelDome: num(r.enamelDome, defaults.relief.enamelDome, -1, 1),
    domeWidth: num(r.domeWidth, defaults.relief.domeWidth, 0.001, 0.5),
    smoothing: num(r.smoothing, defaults.relief.smoothing, 0, 8),
  }

  const render: RenderSettings = {
    materials: [
      resolveMaterial(o.metal, 'metal'),
      resolveMaterial(o.enamel, 'enamel'),
      resolveMaterial(o.base, 'base'),
      resolveMaterial(o.accent, 'accent'),
    ],
    environment: resolveEnvironment(o.environment),
    envRotation: ((num(o.environmentRotation, 0) % 360) * Math.PI) / 180,
    thickness: num(r.thickness, defaults.relief.thickness, 0, 0.5),
    edge: bake.edge,
    ao: num(r.ao, defaults.relief.ao, 0, 1),
    exposure: num(o.exposure, defaults.exposure, 0, 16),
    toneMapping: TONE[o.toneMapping ?? defaults.toneMapping] ?? 0,
    interaction: o.interaction ?? defaults.interaction,
    tiltMax: num(o.tiltMax, defaults.tiltMax, 0, 80),
    pose: {
      pitch: num(o.pose?.pitch, defaults.pose.pitch, -89, 89),
      yaw: num(o.pose?.yaw, defaults.pose.yaw, -180, 180),
      roll: num(o.pose?.roll, defaults.pose.roll, -180, 180),
    },
    idle: o.idle ?? defaults.idle,
    locked: !!o.locked,
    lockedColor: o.lockedColor ?? defaults.lockedColor,
    shadow: num(o.shadow, defaults.shadow, 0, 1),
    padding: num(o.padding, defaults.padding, 0, 0.4),
  }

  const quality = typeof o.quality !== 'number' || !Number.isFinite(o.quality) ? 'auto' : clamp(Math.round(o.quality), 64, 2048)
  return {
    bake,
    bakeKey: stableStringify(bake),
    render,
    renderKey: stableStringify(render),
    quality,
  }
}

function stripUndefined<T extends object>(obj: T): Partial<T> {
  const out: Partial<T> = {}
  for (const k of Object.keys(obj) as (keyof T)[]) if (obj[k] !== undefined) out[k] = obj[k]
  return out
}
