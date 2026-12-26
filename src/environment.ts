import { MAX_LIGHTS } from './render/shaders'
import type { EnvironmentInput, EnvironmentLight, EnvironmentPreset, ImageEnvironment, ProceduralEnvironment } from './types'
import { finiteOr, stableStringify } from './util'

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

/** A light with every field filled in and its size as width × height in degrees. */
export type ResolvedLight = Required<Omit<EnvironmentLight, 'size'>> & { size: [number, number] }

export interface ResolvedProceduralEnvironment {
  top: string
  horizon: string
  bottom: string
  intensity: number
  lights: ResolvedLight[]
}

export type ResolvedEnvironment =
  | { kind: 'procedural'; spec: ResolvedProceduralEnvironment; key: string }
  | { kind: 'image'; spec: Required<ImageEnvironment>; key: string }

function resolveProcedural(input: ProceduralEnvironment): ResolvedProceduralEnvironment {
  // Both cache and redraw keys must describe only the slots the shader reads.
  const lights = input.lights ?? []
  const slots = lights.length > MAX_LIGHTS ? lights.slice(0, MAX_LIGHTS) : lights
  return {
    top: input.top ?? '#555555',
    horizon: input.horizon ?? '#222222',
    bottom: input.bottom ?? '#080808',
    intensity: finiteOr(input.intensity, 1, 0, 10000),
    lights: slots.map((light) => {
      const size = light.size ?? 30
      const [width, height] = Array.isArray(size) ? size : [size, size]
      return {
        azimuth: finiteOr(light.azimuth, 0) % 360,
        elevation: finiteOr(light.elevation, 0, -90, 90),
        size: [finiteOr(width, 30, 0.001, 170), finiteOr(height, 30, 0.001, 170)],
        shape: light.shape ?? 'rect',
        color: light.color ?? '#ffffff',
        intensity: finiteOr(light.intensity, 1, 0, 10000),
        softness: finiteOr(light.softness, 0.5, 0, 1),
      }
    }),
  }
}

export function resolveEnvironment(input: EnvironmentInput | undefined): ResolvedEnvironment {
  if (!input) input = 'studio'
  if (typeof input === 'string') {
    if (Object.prototype.hasOwnProperty.call(environments, input)) {
      return { kind: 'procedural', spec: resolveProcedural(environments[input as EnvironmentPreset]), key: `preset:${input}` }
    }
    input = { url: input }
  }
  if ('url' in input) {
    const spec = { url: input.url, intensity: finiteOr(input.intensity, 1, 0, 10000) }
    return { kind: 'image', spec, key: `url:${spec.url}|${spec.intensity}` }
  }
  const spec = resolveProcedural(input)
  return { kind: 'procedural', spec, key: `proc:${stableStringify(spec)}` }
}
