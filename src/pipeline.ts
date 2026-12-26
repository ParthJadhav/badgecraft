import type { BakeOutput } from './bake/bake'
import { bakeAsync } from './bake/client'
import { PromiseLru } from './cache'
import type { BakeSettings } from './options'
import { prepareSvg, type PrepareOptions } from './svg/prepare'
import { rasterizeSvg } from './svg/rasterize'
import { hashString, stableStringify } from './util'

const RASTER_KEEP_MS = 1000
const RASTER_KEEP_SIZE = 512

// Shadow DOM still inherits custom properties. Relative lengths can also affect
// the measured viewBox. Skip escaped markup that can hide these dependencies.
const pageDependent = /[&\\]|<(?:[^\s<>:]+:)?(?:text|style)\b/i
const relativeLength = /\d(?:r?(?:em|ex|ch|lh|cap|ic)|[sld]?v(?:[whib]|min|max)|cq(?:[whib]|min|max))\b/i
// Match calls to page-defined functions in SVG paint and host color. Requiring
// the opening parenthesis keeps comments and IDs with double hyphens cacheable.
const pageFunction = /(?:^|[^\w-])(?:var|env|light-dark|attr|if|media-progress|container-progress|--[\w\u0080-\uffff-]+)\(/i
// currentColor in the artwork is stable with a fixed host color. In the host's
// own color declaration it inherits from the page, even inside color functions.
const pageColor = /\b(?:currentcolor|inherit|initial|unset|revert(?:-layer)?)\b/i

// One set of four RGBA images (at most 4 MiB) through a slider drag.
interface RasterEntry {
  key: string
  images: Promise<Uint8ClampedArray[]>
  pending: number
  expiresAt: number
  timer?: ReturnType<typeof setTimeout>
}

let recent: RasterEntry | undefined

function rasterizePasses(source: string, prepare: PrepareOptions, size: number) {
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
  if (
    size > RASTER_KEEP_SIZE ||
    pageDependent.test(source) || relativeLength.test(source) || pageFunction.test(source) ||
    pageDependent.test(prepare.color) || pageColor.test(prepare.color) || pageFunction.test(prepare.color)
  ) {
    const [roles, slotsA, slotsB, albedo] = await rasterizePasses(source, prepare, size)
    return bakeAsync({ size, roles, slotsA, slotsB, albedo, params })
  }

  const key = `${sourceKey}:${stableStringify(prepare)}:${size}`
  // A background tab may not have run the eviction timer yet.
  if (recent && (recent.key !== key || (!recent.pending && Date.now() >= recent.expiresAt))) {
    clearTimeout(recent.timer)
    recent = undefined
  }
  recent ??= { key, images: rasterizePasses(source, prepare, size), pending: 0, expiresAt: 0 }
  const entry = recent
  clearTimeout(entry.timer)
  entry.pending++
  try {
    const [roles, slotsA, slotsB, albedo] = await entry.images
    return await bakeAsync({ size, roles, slotsA, slotsB, albedo, params })
  } catch (error) {
    if (recent === entry) recent = undefined
    throw error
  } finally {
    // A faster bake must not start the idle period for a slower sibling.
    if (--entry.pending === 0 && recent === entry) {
      entry.expiresAt = Date.now() + RASTER_KEEP_MS
      entry.timer = setTimeout(() => { recent = undefined }, RASTER_KEEP_MS)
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
