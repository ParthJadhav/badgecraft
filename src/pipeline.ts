import type { BakeOutput } from './bake/bake'
import { bakeAsync } from './bake/client'
import type { BakeSettings } from './options'
import type { BadgeTextures, Renderer } from './render/renderer'
import { prepareSvg } from './svg/prepare'
import { rasterizeSvg } from './svg/rasterize'
import { hashString } from './util'

export function mapsKey(source: string, bakeKey: string, size: number): string {
  return `${hashString(source)}:${hashString(bakeKey)}:${size}`
}

/** SVG → relief maps. Runs the DOM work here and the heavy lifting in a worker. */
export async function bakeSvg(source: string, settings: BakeSettings, size: number): Promise<BakeOutput> {
  const prepared = prepareSvg(
    source,
    {
      mode: settings.mode,
      color: settings.color,
      frame: settings.frame,
      outline: settings.outline,
      autoOutline: settings.autoOutline,
    },
    size,
  )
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
    params: {
      depth: settings.depth,
      rim: settings.rim,
      fillHoles: settings.fillHoles,
      floor: settings.floor,
      profile: settings.profile,
      bevel: settings.bevel,
      edge: settings.edge,
      enamelLevel: settings.enamelLevel,
      enamelDome: settings.enamelDome,
      domeWidth: settings.domeWidth,
      smoothing: settings.smoothing,
    },
  })
}

// Recently baked maps, so remounts and context restores skip the bake.
const cpuCache = new Map<string, Promise<BakeOutput>>()
const cpuBytes = new Map<string, number>()
const CPU_CACHE_ENTRIES = 8
const CPU_CACHE_BYTES = 48 * 1024 * 1024

function cachedBake(key: string, produce: () => Promise<BakeOutput>): Promise<BakeOutput> {
  let pending = cpuCache.get(key)
  if (pending) {
    cpuCache.delete(key)
    cpuCache.set(key, pending)
    return pending
  }
  const job = produce()
  job.then(
    (out) => {
      if (cpuCache.get(key) !== job) return
      cpuBytes.set(key, out.surface.byteLength + out.albedo.byteLength + out.weights.byteLength)
      trimCpuCache()
    },
    () => cpuCache.get(key) === job && cpuCache.delete(key),
  )
  pending = job
  cpuCache.set(key, pending)
  trimCpuCache()
  return pending
}

function trimCpuCache(): void {
  let total = 0
  for (const bytes of cpuBytes.values()) total += bytes
  // Evict oldest first, but always keep the newest entry.
  while (cpuCache.size > 1 && (cpuCache.size > CPU_CACHE_ENTRIES || total > CPU_CACHE_BYTES)) {
    const oldest = cpuCache.keys().next().value!
    total -= cpuBytes.get(oldest) ?? 0
    cpuCache.delete(oldest)
    cpuBytes.delete(oldest)
  }
}

export interface MapsHandle {
  key: string
  textures: BadgeTextures
  /** The cache entry this handle holds a reference on. */
  entry: GpuEntry
}

interface GpuEntry {
  refs: number
  promise: Promise<BadgeTextures>
  textures?: BadgeTextures
  /** Renderer generation the textures were created in (they die with a lost context). */
  generation: number
  disposeTimer?: ReturnType<typeof setTimeout>
}

// Uploaded textures shared by every badge showing the same artwork.
const gpuCaches = new WeakMap<Renderer, Map<string, GpuEntry>>()

function mapsCache(renderer: Renderer): Map<string, GpuEntry> {
  let cache = gpuCaches.get(renderer)
  if (!cache) {
    cache = new Map()
    gpuCaches.set(renderer, cache)
  }
  return cache
}

export async function acquireMaps(
  renderer: Renderer,
  key: string,
  produce: () => Promise<BakeOutput>,
): Promise<MapsHandle> {
  const gpuCache = mapsCache(renderer)
  let entry = gpuCache.get(key)
  // Textures from before a context loss are gone; start over.
  if (entry?.textures && entry.generation !== renderer.generation) entry = undefined
  if (!entry) {
    const created: GpuEntry = {
      refs: 0,
      generation: renderer.generation,
      promise: cachedBake(key, produce).then((out) => {
        created.textures = renderer.createBadgeTextures(out)
        created.generation = renderer.generation
        return created.textures
      }),
    }
    created.promise.catch(() => gpuCache.get(key) === created && gpuCache.delete(key))
    gpuCache.set(key, created)
    entry = created
  }
  entry.refs++
  if (entry.disposeTimer) {
    clearTimeout(entry.disposeTimer)
    entry.disposeTimer = undefined
  }
  try {
    return { key, textures: await entry.promise, entry }
  } catch (error) {
    entry.refs--
    throw error
  }
}

export function releaseMaps(renderer: Renderer, handle: MapsHandle): void {
  const gpuCache = mapsCache(renderer)
  const entry = handle.entry
  entry.refs--
  if (entry.refs > 0) return
  // Keep textures briefly so quick remounts (StrictMode, route changes) reuse them.
  entry.disposeTimer = setTimeout(() => {
    if (entry.refs > 0) return
    if (gpuCache.get(handle.key) === entry) gpuCache.delete(handle.key)
    if (entry.textures && entry.generation === renderer.generation) renderer.deleteBadgeTextures(entry.textures)
  }, 4000)
}
