import { profileKinds, type BakeOutput, type BakeParams } from './bake/bake'
import { bakeAsync } from './bake/client'
import { PromiseLru } from './cache'
import { defaults, type BakeSettings } from './options'
import { isStaticArtwork, prepareSvg } from './svg/prepare'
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

// ResizeObserver callbacks for a batch of mounts can have microtasks between
// them. Share one exact source until a single timer clears the whole batch.
let recentSource: { source: string; hash: string; misses: number } | undefined

function sourceHash(source: string): string {
  // Skip cheap hashes and bound the retained string length in UTF-16 code units.
  if (source.length < 4096 || source.length > 2 * 1024 * 1024) return hashString(source)
  // One edit often starts a new run. After two same-length misses, avoid
  // repeatedly scanning a long common prefix before hashing the whole string.
  if (recentSource && recentSource.misses < 2 && recentSource.source === source) {
    recentSource.misses = 0
    return recentSource.hash
  }

  const hash = hashString(source)
  if (!recentSource) setTimeout(() => { recentSource = undefined }, 0)
  // Matching hashes only re-enable the exact comparison on the next request.
  const misses = recentSource?.source.length === source.length && recentSource.hash !== hash
    ? recentSource.misses + 1 : 0
  recentSource = { source, hash, misses }
  return hash
}

/** The cache key of the relief maps for `source`, and a bake shared by every badge asking for the same key. */
export function reliefMaps(source: string, settings: BakeSettings, size: number) {
  const sourceKey = sourceHash(source)
  // Only the cache key may ignore an unused currentColor. Keep the requested
  // color for preparation and for later edits that switch to different artwork.
  const { prepare } = settings
  const fixedPaint = prepare.color !== defaults.color && isStaticArtwork(source, prepare, { allowCurrentColor: false })
  const keyFor = (bake: BakeSettings) => {
    const keyed = fixedPaint ? { ...bake, prepare: { ...bake.prepare, color: defaults.color } } : bake
    return `${sourceKey}:${hashString(stableStringify(keyed))}:${size}`
  }
  const key = keyFor(settings)

  // Restore only controls unused by the installed maps, then check the full key.
  function matchesInstalled(
    currentKey: string,
    current: BakeParams,
    { hasInset, heightScale }: Pick<BakeOutput, 'hasInset' | 'heightScale'>,
  ): boolean {
    const noInset = hasInset === false
    const { depth } = settings.params
    if (depth !== current.depth) {
      // Only a strictly interior height reveals the unclamped tube scale.
      // The new clamp may touch that scale, but must not move it.
      const interior = current.depth * 0.2 < heightScale && heightScale < current.depth
      const stillFits = depth * 0.2 <= heightScale && heightScale <= depth
      if (current.profile === profileKinds.pillow || !interior || !stillFits) return false
    } else if (!noInset && current.enamelDome !== 0) return false

    const params = { ...settings.params, depth: current.depth }
    if (noInset || current.enamelDome === 0) params.domeWidth = current.domeWidth
    if (noInset) {
      params.enamelLevel = current.enamelLevel
      params.enamelDome = current.enamelDome
    }
    return keyFor({ ...settings, params }) === currentKey && isStaticArtwork(source, settings.prepare)
  }

  return { key, matchesInstalled, bake: () => bakes.get(key, () => bakeSvg(source, settings, size)) }
}
