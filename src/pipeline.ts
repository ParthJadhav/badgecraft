import type { BakeOutput } from './bake/bake'
import { bakeAsync } from './bake/client'
import { PromiseLru } from './cache'
import type { BakeSettings } from './options'
import { prepareSvg } from './svg/prepare'
import { rasterizeSvg } from './svg/rasterize'
import { hashString, stableStringify } from './util'

/** SVG → relief maps. Runs the DOM work here and the heavy lifting in a worker. */
async function bakeSvg(source: string, settings: BakeSettings, size: number): Promise<BakeOutput> {
  const prepared = prepareSvg(source, settings.prepare, size)
  const [roles, slotsA, slotsB, albedo] = await Promise.all([
    rasterizeSvg(prepared.roles, size, '#000'),
    rasterizeSvg(prepared.slotsA, size, '#000'),
    rasterizeSvg(prepared.slotsB, size, '#000'),
    rasterizeSvg(prepared.albedo, size),
  ])
  return bakeAsync({
    size,
    roles,
    slotsA,
    slotsB,
    albedo,
    params: settings.params,
  })
}

// Recently baked maps, so remounts and context restores skip the bake.
const bakes = new PromiseLru<BakeOutput>({
  entries: 8,
  bytes: 48 * 1024 * 1024,
  sizeOf: (out) => out.surface.byteLength + out.albedo.byteLength + out.weights.byteLength,
})

/** The cache key of the relief maps for `source`, and a bake shared by every badge asking for the same key. */
export function reliefMaps(source: string, settings: BakeSettings, size: number): { key: string; bake: () => Promise<BakeOutput> } {
  const key = `${hashString(source)}:${hashString(stableStringify(settings))}:${size}`
  return { key, bake: () => bakes.get(key, () => bakeSvg(source, settings, size)) }
}
