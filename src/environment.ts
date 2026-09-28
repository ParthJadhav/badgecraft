import type { EnvironmentInput, EnvironmentPreset, ImageEnvironment, ProceduralEnvironment } from './types'
import { clamp, stableStringify } from './util'

/**
 * Procedural HDR studio environments. Light positions are relative to the
 * viewer: azimuth 0 is directly behind the camera (what a flat badge face
 * reflects), elevation is degrees above the horizon.
 */
export const environments: Record<EnvironmentPreset, ProceduralEnvironment> = {
  studio: {
    top: '#727984',
    horizon: '#20232a',
    bottom: '#101116',
    intensity: 1,
    // Product-photo softboxes separated by dark space: the gaps give polished
    // metal its contrast, while the wide key still lights coloured enamel.
    lights: [
      { azimuth: -12, elevation: 8, size: [90, 65], intensity: 0.22, color: '#ffffff', softness: 1 },
      { azimuth: -36, elevation: 38, size: [58, 65], intensity: 4.5, color: '#fff8ef', softness: 0.45 },
      { azimuth: 48, elevation: 12, size: [16, 85], intensity: 3.2, color: '#e9f1ff', softness: 0.35 },
      { azimuth: 0, elevation: 72, size: [135, 24], intensity: 3.8, color: '#ffffff', softness: 0.5 },
      { azimuth: -120, elevation: 20, size: [24, 65], intensity: 1.8, color: '#ffffff', softness: 0.4 },
      { azimuth: 135, elevation: 30, size: 34, shape: 'circle', intensity: 2, color: '#fff2dd', softness: 0.6 },
    ],
  },
  soft: {
    top: '#c9ccd2',
    horizon: '#8a8c91',
    bottom: '#3a3a3d',
    intensity: 1,
    lights: [
      { azimuth: 0, elevation: 25, size: [160, 70], intensity: 1.2, color: '#ffffff', softness: 1 },
      { azimuth: -60, elevation: 45, size: [80, 60], intensity: 2, color: '#fffaf0', softness: 1 },
    ],
  },
  sunset: {
    top: '#3b3f7a',
    horizon: '#e0806a',
    bottom: '#1a1012',
    intensity: 1,
    lights: [
      { azimuth: -55, elevation: 12, size: 26, shape: 'circle', intensity: 14, color: '#ffb46b', softness: 0.6 },
      { azimuth: 0, elevation: 15, size: [120, 40], intensity: 0.9, color: '#ffc7a8', softness: 1 },
      { azimuth: 70, elevation: 40, size: [60, 40], intensity: 1.6, color: '#8fa6ff', softness: 0.8 },
    ],
  },
  night: {
    top: '#101218',
    horizon: '#07080b',
    bottom: '#020203',
    intensity: 1,
    lights: [
      { azimuth: -30, elevation: 40, size: [30, 22], intensity: 9, color: '#ffffff', softness: 0.35 },
      { azimuth: 115, elevation: 25, size: [16, 60], intensity: 5, color: '#dfe8ff', softness: 0.3 },
      { azimuth: -135, elevation: 15, size: [14, 50], intensity: 4, color: '#ffffff', softness: 0.3 },
      { azimuth: 0, elevation: 10, size: [90, 30], intensity: 0.45, color: '#ffffff', softness: 1 },
    ],
  },
  neon: {
    top: '#1a1030',
    horizon: '#101018',
    bottom: '#050508',
    intensity: 1,
    lights: [
      { azimuth: -45, elevation: 25, size: [20, 80], intensity: 6, color: '#ff3fa4', softness: 0.4 },
      { azimuth: 45, elevation: 25, size: [20, 80], intensity: 6, color: '#2fd8ff', softness: 0.4 },
      { azimuth: 0, elevation: 60, size: [120, 18], intensity: 3, color: '#b98cff', softness: 0.6 },
      { azimuth: 0, elevation: 10, size: [100, 40], intensity: 0.8, color: '#ffffff', softness: 1 },
    ],
  },
}

export type ResolvedEnvironment =
  | { kind: 'procedural'; spec: ProceduralEnvironment; key: string }
  | { kind: 'image'; spec: ImageEnvironment; key: string }

export function resolveEnvironment(input: EnvironmentInput | undefined): ResolvedEnvironment {
  if (!input) input = 'studio'
  if (typeof input === 'string') {
    const spec = Object.prototype.hasOwnProperty.call(environments, input) ? environments[input as EnvironmentPreset] : undefined
    if (spec) return { kind: 'procedural', spec, key: `preset:${input}` }
    // Any other string is treated as an image URL.
    return { kind: 'image', spec: { url: input }, key: `url:${input}|1` }
  }
  const finite = (value: number | undefined, fallback: number, lo: number, hi: number) =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(value, lo, hi) : fallback
  const intensity = finite(input.intensity, 1, 0, 10000)
  if ('url' in input) {
    const spec = { url: input.url, intensity }
    return { kind: 'image', spec, key: `url:${spec.url}|${intensity}` }
  }
  const spec: ProceduralEnvironment = {
    ...input,
    intensity,
    lights: input.lights?.map((light) => {
      const size = light.size ?? 30
      const dimensions = Array.isArray(size) ? size : [size, size]
      return {
        ...light,
        azimuth: finite(light.azimuth, 0, -Infinity, Infinity) % 360,
        elevation: finite(light.elevation, 0, -90, 90),
        intensity: finite(light.intensity, 1, 0, 10000),
        softness: finite(light.softness, 0.5, 0, 1),
        size: dimensions.map((value) => finite(value, 30, 0.001, 170)) as [number, number],
      }
    }),
  }
  return { kind: 'procedural', spec, key: `proc:${stableStringify(spec)}` }
}
