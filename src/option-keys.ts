import type { BadgeOptions } from './types'

/** Every key of BadgeOptions, used by the framework wrappers to split props. */
export const optionKeys = [
  'svg',
  'mode',
  'metal',
  'enamel',
  'base',
  'accent',
  'color',
  'frame',
  'rim',
  'outline',
  'fillHoles',
  'relief',
  'environment',
  'environmentRotation',
  'exposure',
  'toneMapping',
  'interaction',
  'tiltMax',
  'pose',
  'idle',
  'locked',
  'lockedColor',
  'shadow',
  'quality',
  'padding',
  'onReady',
  'onError',
] as const satisfies readonly (keyof BadgeOptions)[]

// Compile-time guard: adding an option without listing it here is a type error.
type Missing = Exclude<keyof BadgeOptions, (typeof optionKeys)[number]>
const exhaustive: Missing extends never ? true : Missing = true
void exhaustive

export const optionKeySet: ReadonlySet<string> = new Set(optionKeys)

/** Collect defined option values from an arbitrary props object. */
export function pickOptions(source: Record<string, unknown>): BadgeOptions {
  const out: Record<string, unknown> = {}
  for (const key of optionKeys) if (source[key] !== undefined) out[key] = source[key]
  return out as unknown as BadgeOptions
}

export function cssSize(size: number | string | undefined, fallback = 160): string {
  const s = size ?? fallback
  return typeof s === 'number' ? `${s}px` : s
}
