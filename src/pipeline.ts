import type { BakeOutput } from './bake/bake'
import { bakeAsync } from './bake/client'
import { PromiseLru } from './cache'
import type { BakeSettings } from './options'
import { prepareSvg, type PrepareOptions } from './svg/prepare'
import { rasterizeSvg } from './svg/rasterize'
import { hashString, stableStringify } from './util'

const RASTER_KEEP_MS = 1000
const RASTER_KEEP_SIZE = 512

// Keep one set of four RGBA images (at most 4 MiB) through a slider drag.
// Text metrics and stylesheets can depend on fonts or media queries outside the key.
const pageDependent = /<(?:[\w.-]+:)?(?:text|style)\b/i
let recent: { key: string; images: Promise<Uint8ClampedArray[]>; expiry?: ReturnType<typeof setTimeout> } | undefined

async function rasterizePasses(source: string, prepare: PrepareOptions, size: number): Promise<Uint8ClampedArray[]> {
  const prepared = prepareSvg(source, prepare, size)
  return Promise.all([
    rasterizeSvg(prepared.roles, size, '#000'),
    rasterizeSvg(prepared.slotsA, size, '#000'),
    rasterizeSvg(prepared.slotsB, size, '#000'),
    rasterizeSvg(prepared.albedo, size),
  ])
}

/** SVG → relief maps. Runs the DOM work here and the heavy lifting in a worker. */
async function bakeSvg(source: string, { prepare, params }: BakeSettings, size: number, sourceKey: string): Promise<BakeOutput> {
  const bake = ([roles, slotsA, slotsB, albedo]: Uint8ClampedArray[]) =>
    bakeAsync({ size, roles, slotsA, slotsB, albedo, params })
  if (size > RASTER_KEEP_SIZE || pageDependent.test(source)) {
    return bake(await rasterizePasses(source, prepare, size))
  }

  const key = `${sourceKey}:${stableStringify(prepare)}:${size}`
  clearTimeout(recent?.expiry)
  if (recent?.key !== key) recent = { key, images: rasterizePasses(source, prepare, size) }
  const entry = recent
  try {
    return await bake(await entry.images)
  } catch (error) {
    if (recent === entry) recent = undefined
    throw error
  } finally {
    // An older bake may finish after a newer artwork has taken its place.
    if (recent === entry) {
      clearTimeout(entry.expiry)
      entry.expiry = setTimeout(() => { recent = undefined }, RASTER_KEEP_MS)
    }
  }
}

// Recently baked maps, so remounts and context restores skip the bake.
const bakes = new PromiseLru<BakeOutput>({
  entries: 8,
  bytes: 48 * 1024 * 1024,
  sizeOf: (out) => out.surface.byteLength + out.albedo.byteLength + out.weights.byteLength,
})

/** The cache key of the relief maps for `source`, and a bake shared by every badge asking for the same key. */
export function reliefMaps(source: string, settings: BakeSettings, size: number): { key: string; bake: () => Promise<BakeOutput> } {
  const sourceKey = hashString(source)
  const key = `${sourceKey}:${hashString(stableStringify(settings))}:${size}`
  return { key, bake: () => bakes.get(key, () => bakeSvg(source, settings, size, sourceKey)) }
}
