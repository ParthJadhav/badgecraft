import type { BakeParams } from './bake/bake'
import type { Lease } from './cache'
import { linearRgb } from './color'
import { DEFAULT_SIZE, resolveOptions, resolvePose, type Resolved, type RenderSettings } from './options'
import { reliefMaps } from './pipeline'
import { Renderer, type BadgeTextures, type EnvTextures } from './render/renderer'
import { schedule, unschedule, type FrameTask } from './scheduler'
import { loadSvgSource } from './svg/load'
import { parseSvg } from './svg/prepare'
import type { BadgeOptions, BadgecraftHandle } from './types'
import { clamp } from './util'

const MAX_PIXELS = 2048
// Count the whole pipeline, including rasterization and texture upload. Short overlaps
// can keep the workers fed, but a longer queue makes the last edit wait behind stale work.
const MAX_BAKES = 8
/** Yaw speed (degrees/s) above which a released drag keeps spinning freely before settling. */
const COAST_MIN_SPEED = 120

/** The whole turn (multiple of 360 degrees) nearest to `yaw`, where the badge faces forward. */
const nearestTurn = (yaw: number) => Math.round(yaw / 360) * 360

/** Rebake only when the wanted relief maps are clearly larger than the current ones. */
const outgrows = (wanted: number, current: number) => wanted > current * 1.25

// CSS Typed OM gives computed values (including !important overrides) without
// resolving used sizes. Reading clientHeight after every canvas insertion would
// otherwise lay out the whole grid once per badge.
function hasFixedHostSize(host: HTMLElement): boolean {
  const { width, height } = host.style
  if (!/^[1-9]\d*px$/.test(width) || !/^[1-9]\d*px$/.test(height)) return false
  const style = host.computedStyleMap?.()
  if (!style || String(style.get('width')) !== width || String(style.get('height')) !== height) return false
  const display = String(style.get('display'))
  if (display !== 'block' && display !== 'inline-block') return false
  // A height constraint, borders, scrollbars or flex shrinking can still
  // collapse the client height. Keep the synchronous defaults in those cases.
  if (String(style.get('max-height')) !== 'none' || String(style.get('box-sizing')) !== 'content-box' ||
      String(style.get('overflow-x')) !== 'visible' || !host.parentElement || host.assignedSlot) return false
  const parent = getComputedStyle(host.parentElement)
  return parent.display === 'block' || parent.display === 'grid' || parent.display === 'inline-grid' ||
    (parent.display.endsWith('flex') && parent.flexDirection.startsWith('row') && parent.writingMode === 'horizontal-tb')
}

interface Spring {
  x: number
  v: number
  target: number
}

interface Fallback {
  image: HTMLImageElement
  reusable: boolean
}

function stepSpring(s: Spring, dt: number, stiffness: number, damping: number): boolean {
  const steps = Math.ceil(dt / (1 / 240))
  const h = dt / steps
  for (let i = 0; i < steps; i++) {
    const a = stiffness * (s.target - s.x) - damping * s.v
    s.v += a * h
    s.x += s.v * h
  }
  if (Math.abs(s.target - s.x) < 0.02 && Math.abs(s.v) < 0.2) {
    s.x = s.target
    s.v = 0
    return false
  }
  return true
}

let motionQuery: { view: Window; matcher: typeof matchMedia; list: MediaQueryList } | undefined

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false
  const matcher = window.matchMedia
  if (typeof matcher !== 'function') return false
  if (motionQuery?.view === window && motionQuery.matcher === matcher) return motionQuery.list.matches

  const list = matcher.call(window, '(prefers-reduced-motion: reduce)')
  // Native lists read matches from the prototype. Shims may store a snapshot on each instance.
  motionQuery = typeof window.MediaQueryList === 'function' && list instanceof window.MediaQueryList &&
    !Object.prototype.hasOwnProperty.call(list, 'matches')
    ? { view: window, matcher, list }
    : undefined
  return list.matches
}

/**
 * A badge rendered into `host`. Framework wrappers (React, Vue, the
 * custom element) are thin layers over this class.
 */
export class Badgecraft implements BadgecraftHandle, FrameTask {
  readonly host: HTMLElement
  readonly canvas: HTMLCanvasElement
  /** Resolves once the badge has been baked and drawn; rejects if that fails. */
  readonly ready: Promise<void>

  private ctx: CanvasRenderingContext2D
  private options: BadgeOptions
  private resolved: Resolved
  private renderer: Renderer | null
  private maps: Lease<BadgeTextures> | null = null
  private mapParams?: BakeParams
  // Keep the displayed depth with its maps while replacement artwork loads.
  private mapToken = 0
  private pillowDepth: number | null = null
  private mapSize = 0
  private pendingSize = 0
  private env: Lease<EnvTextures> | null = null
  private fallback: Fallback | null = null
  private bakeToken = 0
  private baking = 0
  /** Only the latest options need a bake when a slot opens. */
  private queued = false
  private envToken = 0
  private visible = true
  private destroyed = false
  private dirty = true
  private sampled = false
  private canvasResets?: MutationObserver
  private isReady = false
  private resolveReady!: () => void
  private rejectReady!: (error: Error) => void
  private cleanups: (() => void)[] = []

  // Motion state, in degrees.
  private pitch: Spring = { x: 0, v: 0, target: 0 }
  private yaw: Spring = { x: 0, v: 0, target: 0 }
  private hover: { x: number; y: number } | null = null
  private drag: { id: number; x: number; y: number; yaw: number; pitch: number; t: number; vx: number } | null = null
  private coasting = false
  private spinning = false
  private time = 0
  private shine = 0
  private shineStart = -1

  constructor(host: HTMLElement, options: BadgeOptions) {
    this.host = host
    this.options = { ...options }
    this.resolved = resolveOptions(this.options)
    this.ready = new Promise((resolve, reject) => {
      this.resolveReady = resolve
      this.rejectReady = reject
    })
    // Failures are reported through onError; don't also surface an unhandled rejection.
    this.ready.catch(() => {})

    this.canvas = document.createElement('canvas')
    this.canvas.setAttribute('aria-hidden', 'true')
    this.canvas.style.cssText = 'display:block;width:100%;height:100%;'
    // Zero until the first layout so nothing is baked at a guessed size.
    this.canvas.width = 0
    this.canvas.height = 0
    host.appendChild(this.canvas)
    if (!host.hasAttribute('role')) host.setAttribute('role', 'img')
    if (!hasFixedHostSize(host)) this.ensureHostSize()
    const ctx = this.canvas.getContext('2d')
    if (!ctx) {
      this.canvas.remove()
      throw new Error('badgecraft: 2D canvas unavailable')
    }
    this.ctx = ctx

    this.renderer = Renderer.shared()
    if (this.renderer) {
      this.cleanups.push(this.renderer.onRestore(() => this.handleContextRestore()))
    }

    this.observe()
    this.bindPointer()
    this.applyInteractionStyle()
    this.loadEnvironment()
  }

  private ensureHostSize(): void {
    const host = this.host
    // Give an unsized host a sensible default. Skip hosts that aren't rendered yet
    // (display:none, hidden tabs): their stylesheet size will apply once shown.
    if (host.getClientRects().length > 0) {
      const style = getComputedStyle(host)
      if (host.clientHeight === 0 && !style.aspectRatio.includes('/')) host.style.aspectRatio = '1 / 1'
      if (host.clientWidth === 0 && style.display === 'inline') host.style.display = 'inline-block'
      if (host.clientWidth === 0 && !host.style.width) host.style.width = `${DEFAULT_SIZE}px`
    }
  }

  /** Merge new options. Only what changed is recomputed. */
  update(partial: Partial<BadgeOptions>): void {
    this.setOptions({ ...this.options, ...partial })
  }

  /** Replace all options. */
  setOptions(options: BadgeOptions): void {
    if (this.destroyed) return
    const prev = this.resolved
    const prevSvg = this.options.svg
    this.options = { ...options }
    this.resolved = resolveOptions(this.options)
    const next = this.resolved
    // Keep painting the old image while its replacement loads, but never reuse
    // it for the new inputs, even if that load fails or is superseded.
    if (this.fallback && (this.options.svg !== prevSvg || next.bake.prepare.color !== prev.bake.prepare.color)) {
      this.fallback.reusable = false
    }
    const needsLargerMaps = next.quality === 'auto' && next.render.padding !== prev.render.padding && outgrows(this.targetMapSize(), this.mapSize)
    if (next.bakeKey !== prev.bakeKey || this.options.svg !== prevSvg || next.quality !== prev.quality || needsLargerMaps) {
      this.rebuild()
    } else if (next.render.pillowDepth !== prev.render.pillowDepth) {
      // Re-read mutable elements and retry a failed load. An in-flight bake
      // will pick up the latest depth when its maps become current.
      if (typeof this.options.svg !== 'string') this.rebuild()
      else if (this.mapToken === this.bakeToken) this.pillowDepth = next.render.pillowDepth
      else if (!this.pendingSize) this.rebuild()
    }
    const before = prev.render.environment
    const after = next.render.environment
    // Compare normalized image fields directly to avoid flattening large URL cache keys.
    const environmentChanged = before.kind === 'image' && after.kind === 'image'
      ? before.spec.url !== after.spec.url || before.spec.intensity !== after.spec.intensity
      : before.key !== after.key
    if (environmentChanged) this.loadEnvironment(true)
    if (next.render.interaction !== prev.render.interaction || next.render.locked !== prev.render.locked) {
      this.stopMotion()
      this.applyInteractionStyle()
    } else if (prev.render.locked && next.render.locked &&
        prev.render.padding === next.render.padding && prev.render.lockedColor === next.render.lockedColor) {
      // The locked shader uses only the baked outline and its colour. New maps
      // invalidate on arrival. Keep the clock and settling motion ticking
      // without forcing a draw or clearing a pending one.
      if (next.renderKey !== prev.renderKey) schedule(this)
      return
    }
    if (environmentChanged || next.renderKey !== prev.renderKey) this.invalidate()
  }

  spin(turns = 1): void {
    if (this.destroyed || this.resolved.render.locked || !Number.isFinite(turns * 360) || prefersReducedMotion()) return
    this.spinning = true
    this.coasting = false
    this.yaw.target = nearestTurn(this.yaw.x) + 360 * turns
    this.pitch.target = 0
    this.invalidate()
  }

  /** Sweep a highlight across the badge once. */
  glint(): void {
    if (this.destroyed || this.resolved.render.locked || prefersReducedMotion()) return
    this.shineStart = this.time
    this.invalidate()
  }

  /** Synchronously draw one absolute pose into the reusable badge canvas. */
  renderFrame(pose: NonNullable<BadgeOptions['pose']>, signal?: AbortSignal): HTMLCanvasElement {
    signal?.throwIfAborted()
    if (this.destroyed) throw new DOMException('badgecraft: destroyed', 'InvalidStateError')
    if (!this.isReady || !this.renderer || this.renderer.contextLost || !this.maps || !this.env ||
        !this.canvas.width || !this.canvas.height) {
      throw new DOMException('badgecraft: a ready WebGL badge is required', 'InvalidStateError')
    }
    this.renderNow(resolvePose(pose))
    return this.canvas
  }

  toDataURL(type = 'image/png', quality?: number): string {
    this.renderNow()
    return this.canvas.toDataURL(type, quality)
  }

  async toBlob(type = 'image/png', quality?: number): Promise<Blob | null> {
    this.renderNow()
    return new Promise((resolve) => this.canvas.toBlob(resolve, type, quality))
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.queued = false
    this.bakeToken++
    this.envToken++
    if (!this.isReady) this.rejectReady(new DOMException('badgecraft: destroyed before ready', 'AbortError'))
    unschedule(this)
    this.cleanups.forEach((fn) => fn())
    if (this.maps && this.renderer) this.renderer.releaseBadgeTextures(this.maps)
    if (this.env && this.renderer) this.renderer.releaseEnvironment(this.env)
    this.maps = null
    this.env = null
    this.fallback = null
    this.canvas.remove()
  }

  private observe(): void {
    let axes: MutationObserver | undefined
    let width = -1
    let height = -1
    const ro = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1]
      const box = entry.devicePixelContentBoxSize?.[0]
      const dpr = window.devicePixelRatio || 1
      let w = box ? box.inlineSize : Math.round(entry.contentRect.width * dpr)
      let h = box ? box.blockSize : Math.round(entry.contentRect.height * dpr)
      if (box && /^(vertical|sideways)-/.test(getComputedStyle(this.canvas).writingMode)) [w, h] = [h, w]
      // Drawing can call onReady, which may change the writing mode. Read it first.
      if (!axes && w > 0 && h > 0) axes = this.fixAxes(observeSize)
      // Fixing the axes reports the same size again. Resizing would restart a failed load.
      if (w === width && h === height) return
      width = w
      height = h
      this.resize(w, h)
    })
    const observeSize = () => {
      ro.disconnect()
      try {
        ro.observe(this.canvas, { box: 'device-pixel-content-box' })
      } catch {
        ro.observe(this.canvas)
      }
    }
    observeSize()
    this.cleanups.push(() => ro.disconnect())

    const restore = () => this.invalidate()
    this.canvas.addEventListener('contextrestored', restore)
    this.cleanups.push(() => this.canvas.removeEventListener('contextrestored', restore))

    if (typeof IntersectionObserver !== 'undefined') {
      // Even assigning canvas.width to itself erases the bitmap without a layout resize.
      this.canvasResets = new MutationObserver(() => { this.dirty = true })
      this.canvasResets.observe(this.canvas, { attributeFilter: ['width', 'height'] })
      this.cleanups.push(() => this.canvasResets?.disconnect())

      const io = new IntersectionObserver(
        (entries) => {
          this.visible = entries[entries.length - 1].isIntersecting
          if (!this.visible || this.destroyed) return
          // Resume motion without repainting a settled canvas. An absolute sample
          // temporarily replaces the live pose without changing the motion state.
          if (this.sampled) this.dirty = true
          schedule(this)
        },
        { rootMargin: '200px' },
      )
      io.observe(this.canvas)
      this.cleanups.push(() => io.disconnect())
    }
  }

  /**
   * ResizeObserver compares logical sizes, so it skips a writing-mode change that
   * only swaps width and height. Keep the canvas horizontal to make them physical.
   * Wait for a real size: until then this could stretch a host without a width.
   */
  private fixAxes(remeasure: () => void): MutationObserver | undefined {
    if (typeof MutationObserver === 'undefined') return
    const { style } = this.canvas
    const measured = getComputedStyle(this.canvas).writingMode
    const fix = () => {
      if (style.getPropertyValue('writing-mode') === 'horizontal-tb' && style.getPropertyPriority('writing-mode')) return
      style.setProperty('writing-mode', 'horizontal-tb', 'important')
    }
    // Callers can edit the inline style. Fix it again before the next layout.
    const axes = new MutationObserver(fix)
    this.cleanups.push(() => axes.disconnect())
    // Changing the observed box during delivery would report a feedback-loop error.
    requestAnimationFrame(() => {
      if (this.destroyed) return
      fix()
      axes.observe(this.canvas, { attributeFilter: ['style'] })
      // The last reported size was logical, so a swap later in this frame could match it.
      if (measured !== 'horizontal-tb') remeasure()
    })
    return axes
  }

  private resize(w: number, h: number): void {
    if (w <= 0 || h <= 0) {
      // Size defaults can change layout. Apply them outside ResizeObserver
      // delivery to avoid a feedback-loop error on newly attached hosts.
      if (this.host.getClientRects().length > 0) {
        requestAnimationFrame(() => { if (!this.destroyed) this.ensureHostSize() })
      }
      return
    }
    const scale = Math.min(1, MAX_PIXELS / Math.max(w, h))
    w = Math.max(1, Math.round(w * scale))
    h = Math.max(1, Math.round(h * scale))
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
      this.canvasResets?.takeRecords() // We repaint our own resizes synchronously below.
      this.dirty = true
    }
    const wanted = this.targetMapSize()
    const grow = !this.maps || outgrows(wanted, this.mapSize)
    if (grow && wanted !== this.pendingSize && this.renderer) this.rebuild()
    else if (!this.renderer && !this.fallback) this.rebuild()
    // Draw synchronously so a resize never shows an empty frame.
    if (this.renderer) this.renderNow()
    else this.paintFallback()
  }

  private targetMapSize(): number {
    const q = this.resolved.quality
    if (q !== 'auto') return q
    const px = Math.max(this.canvas.width, this.canvas.height) * (1 - 2 * this.resolved.render.padding)
    return clamp(Math.ceil((px * 1.2) / 64) * 64, 256, 1024)
  }

  private async rebuild(): Promise<void> {
    const token = ++this.bakeToken
    this.queued = false
    this.pendingSize = 0
    if (this.canvas.width <= 0 && this.resolved.quality === 'auto') return
    const size = this.targetMapSize()
    this.pendingSize = size
    try {
      const source = await loadSvgSource(this.options.svg)
      if (token !== this.bakeToken || this.destroyed) return
      if (!this.renderer) {
        if (!this.fallback?.reusable) {
          const fallback = await this.loadFallback(source)
          if (token !== this.bakeToken || this.destroyed) return
          this.fallback = fallback
        }
        this.paintFallback()
        return
      }
      const settings = this.resolved.bake
      const maps = reliefMaps(source, settings, size)
      if (this.maps && (this.maps.key === maps.key || (this.mapParams && maps.matchesInstalled(this.maps.key, this.mapParams, this.maps.value)))) {
        this.mapToken = token
        if (this.pillowDepth !== this.resolved.render.pillowDepth) {
          this.pillowDepth = this.resolved.render.pillowDepth
          this.invalidate()
        }
        return
      }
      if (this.baking >= MAX_BAKES) {
        this.queued = true
        return
      }
      let handle: Lease<BadgeTextures>
      this.baking++
      try {
        handle = await this.renderer.acquireBadgeTextures(maps.key, maps.bake)
      } finally {
        this.baking--
        if (this.queued) this.rebuild()
      }
      if (token !== this.bakeToken || this.destroyed) {
        this.renderer.releaseBadgeTextures(handle)
        return
      }
      if (this.maps) this.renderer.releaseBadgeTextures(this.maps)
      this.maps = handle
      this.mapParams = settings.params
      this.mapSize = size
      this.mapToken = token
      this.pillowDepth = this.resolved.render.pillowDepth
      this.invalidate()
    } catch (error) {
      if (token === this.bakeToken) this.fail(error)
    } finally {
      if (token === this.bakeToken && !this.queued) this.pendingSize = 0
    }
  }

  private async loadEnvironment(fromUpdate = false): Promise<void> {
    if (!this.renderer) return
    const token = ++this.envToken
    const env = this.resolved.render.environment
    // Skip superseded updates before starting a download or filtering textures.
    // Relative URLs need the current base URI and blob URLs can be revoked immediately.
    if (fromUpdate && (env.kind === 'procedural' || /^https?:\/\//i.test(env.spec.url))) {
      await Promise.resolve()
      if (token !== this.envToken || this.destroyed) return
    }
    try {
      const handle = await this.renderer.acquireEnvironment(env)
      if (token !== this.envToken || this.destroyed) {
        this.renderer.releaseEnvironment(handle)
        return
      }
      if (this.env) this.renderer.releaseEnvironment(this.env)
      this.env = handle
      this.invalidate()
    } catch (error) {
      if (token === this.envToken && !this.renderer.contextLost) this.fail(error)
    }
  }

  private handleContextRestore(): void {
    if (this.destroyed) return
    this.maps = null
    this.env = null
    this.mapSize = 0
    this.loadEnvironment()
    this.rebuild()
  }

  private fail(error: unknown): void {
    if (this.destroyed) return
    const err = error instanceof Error ? error : new Error(String(error))
    if (!this.isReady) this.rejectReady(err)
    if (this.options.onError) this.options.onError(err)
    else console.error(err)
  }

  private markReady(): void {
    if (this.isReady) return
    this.isReady = true
    this.resolveReady()
    this.options.onReady?.()
  }

  /** Without WebGL2, show the flat artwork. */
  private async loadFallback(source: string): Promise<Fallback> {
    const root = parseSvg(source)
    // Only immutable inline markup qualifies. After SVG sanitization, CSS
    // and embedded images can still change independently of the options.
    const input = this.options.svg
    const reusable = typeof input === 'string' && input.trimStart().startsWith('<') &&
      !root.hasAttribute('style') && !root.querySelector('style, [style], image, feImage, animateColor')
    if (!root.hasAttribute('color')) root.setAttribute('color', this.resolved.bake.prepare.color)
    source = new XMLSerializer().serializeToString(root)
    // The finally block revokes this URL on both successful and failed image decoding.
    // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke
    const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }))
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      return { image: img, reusable }
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  private paintFallback(): void {
    const img = this.fallback?.image
    if (!img || this.destroyed) return
    const { width, height } = this.canvas
    if (width <= 0 || height <= 0) return
    this.ctx.clearRect(0, 0, width, height)
    const s = Math.min(width, height) * (1 - 2 * this.resolved.render.padding)
    const scale = s / Math.max(img.naturalWidth, img.naturalHeight)
    const w = img.naturalWidth * scale
    const h = img.naturalHeight * scale
    this.ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h)
    this.dirty = false
    this.markReady()
  }

  private invalidate(): void {
    this.dirty = true
    if (!this.destroyed) schedule(this)
  }

  private renderNow(frame?: RenderSettings['pose'], scheduled = false): void {
    const r = this.renderer
    if (!r) {
      this.paintFallback()
      return
    }
    if (!this.maps || !this.env || this.destroyed || r.contextLost) return
    if (this.canvas.width <= 0) return
    const s = this.resolved.render
    const pose = frame ?? s.pose
    const rad = Math.PI / 180
    r.draw(
      {
        width: this.canvas.width,
        height: this.canvas.height,
        maps: this.maps.value,
        depth: this.pillowDepth ?? this.maps.value.heightScale,
        env: this.env.value,
        materials: s.materials,
        pitch: ((frame ? 0 : this.pitch.x) + (s.locked ? 0 : pose.pitch)) * rad,
        yaw: ((frame ? 0 : this.yaw.x) + (s.locked ? 0 : pose.yaw)) * rad,
        roll: (s.locked ? 0 : pose.roll) * rad,
        thickness: s.thickness,
        edge: s.edge,
        ao: s.ao,
        exposure: s.exposure,
        toneMapping: s.toneMapping,
        envRotation: s.envRotation,
        locked: s.locked,
        lockedColor: linearRgb(s.lockedColor),
        shadow: s.shadow,
        padding: s.padding,
        shine: frame ? 0 : this.shine,
      },
      this.ctx,
      // First draws can synchronously call user code through onReady.
      scheduled && this.isReady,
    )
    this.sampled = !!frame
    if (frame) return
    this.dirty = false
    this.markReady()
  }

  /** Scheduler callback: advance motion, redraw if needed. */
  frame(dt: number): boolean {
    if (this.destroyed) return false
    this.time += dt
    const s = this.resolved.render
    const reduced = prefersReducedMotion()
    const canFloat = s.idle === 'float' && !reduced && !s.locked
    let moving = false
    const before = this.pitch.x + this.yaw.x * 1e3 + this.shine * 1e7

    if (!this.drag && !this.spinning && !this.coasting) {
      let tp = 0
      let ty = 0
      if (this.hover && s.interaction === 'tilt' && !s.locked) {
        const max = reduced ? s.tiltMax * 0.4 : s.tiltMax
        tp = this.hover.y * max
        ty = this.hover.x * max
      } else if (canFloat) {
        tp = Math.sin(this.time * 0.9) * 4
        ty = Math.sin(this.time * 0.6 + 1.3) * 7
        moving = true
      }
      this.pitch.target = tp
      this.yaw.target = nearestTurn(this.yaw.x) + ty
    }

    if (this.drag) {
      moving = true
    } else if (this.coasting) {
      this.yaw.x += this.yaw.v * dt
      this.yaw.v *= Math.exp(-dt * 1.6)
      stepSpring(this.pitch, dt, 120, 18)
      if (Math.abs(this.yaw.v) < COAST_MIN_SPEED) {
        this.coasting = false
        this.spinning = true
        this.yaw.target = nearestTurn(this.yaw.x)
      }
      moving = true
    } else {
      const k = this.spinning ? 26 : 140
      const c = this.spinning ? 2 * Math.sqrt(k) * 0.82 : 2 * Math.sqrt(k) * 0.72
      const a = stepSpring(this.pitch, dt, k, c)
      const b = stepSpring(this.yaw, dt, k, c)
      if (!a && !b && this.spinning) {
        this.spinning = false
        this.yaw.x = this.yaw.target = ((this.yaw.x % 360) + 360) % 360
        moving = canFloat || this.hover !== null
      }
      moving = moving || a || b
    }

    if (s.idle === 'shine' && !reduced && !s.locked && this.shineStart < 0) {
      if (this.time % 5 < dt) this.shineStart = this.time
      moving = true
    }
    if (this.shineStart >= 0) {
      const t = (this.time - this.shineStart) / 1.3
      this.shine = t >= 1 ? 0 : Math.max(0.0001, t)
      if (t >= 1) this.shineStart = -1
      moving = true
    }

    // Redraw whenever the pose changed, including the frame a spring snaps to rest.
    if (this.pitch.x + this.yaw.x * 1e3 + this.shine * 1e7 !== before) this.dirty = true
    // Static redraws happen even off-screen (cheap, and nothing is blank when scrolled to);
    // only visible WebGL badges can animate the pose or shine.
    if (this.dirty) this.renderNow(undefined, true)
    return moving && this.visible && this.renderer !== null
  }

  private stopMotion(): void {
    const id = this.drag?.id
    this.drag = null
    if (id !== undefined && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id)
    this.hover = null
    this.coasting = false
    this.spinning = false
    this.pitch.v = this.yaw.v = 0
    this.pitch.target = 0
    this.yaw.target = nearestTurn(this.yaw.x)
  }

  private applyInteractionStyle(): void {
    const mode = this.resolved.render.locked ? 'none' : this.resolved.render.interaction
    // Only dragging uses touch. Otherwise a swipe that starts on the badge scrolls the page or carousel.
    this.canvas.style.touchAction = mode === 'drag' ? 'none' : 'auto'
    this.canvas.style.cursor = mode === 'drag' ? 'grab' : ''
  }

  private bindPointer(): void {
    const el = this.canvas
    const local = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect()
      return {
        x: clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1),
        y: clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1),
      }
    }
    const onMove = (e: PointerEvent) => {
      if (this.resolved.render.locked) return
      const mode = this.resolved.render.interaction
      if (mode === 'tilt' && e.pointerType !== 'touch') {
        this.hover = local(e)
        this.invalidate()
      }
      if (this.drag && e.pointerId === this.drag.id) {
        const dx = e.clientX - this.drag.x
        const dy = e.clientY - this.drag.y
        const now = performance.now()
        const prevYaw = this.yaw.x
        this.yaw.x = this.drag.yaw + dx * 0.7
        this.pitch.x = clamp(this.drag.pitch + dy * 0.35, -30, 30)
        const dt = Math.max(1, now - this.drag.t) / 1000
        this.drag.vx = this.drag.vx * 0.6 + ((this.yaw.x - prevYaw) / dt) * 0.4
        this.drag.t = now
        this.yaw.v = 0
        this.pitch.v = 0
        this.invalidate()
      }
    }
    const onLeave = () => {
      if (this.resolved.render.locked) return
      this.hover = null
      this.invalidate()
    }
    const onDown = (e: PointerEvent) => {
      if (this.drag || e.button !== 0 || this.resolved.render.interaction !== 'drag' || this.resolved.render.locked) return
      el.setPointerCapture(e.pointerId)
      this.spinning = false
      this.coasting = false
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: this.yaw.x, pitch: this.pitch.x, t: performance.now(), vx: 0 }
      el.style.cursor = 'grabbing'
      this.invalidate()
    }
    const onUp = (e: PointerEvent) => {
      if (!this.drag || e.pointerId !== this.drag.id) return
      const idle = performance.now() - this.drag.t > 80
      this.yaw.v = idle || e.type !== 'pointerup' || prefersReducedMotion() ? 0 : clamp(this.drag.vx, -2400, 2400)
      this.drag = null
      el.style.cursor = 'grab'
      this.pitch.target = 0
      if (Math.abs(this.yaw.v) > COAST_MIN_SPEED) this.coasting = true
      else {
        this.spinning = true
        this.yaw.target = nearestTurn(this.yaw.x)
      }
      this.invalidate()
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
    el.addEventListener('lostpointercapture', onUp)
    this.cleanups.push(() => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      el.removeEventListener('lostpointercapture', onUp)
    })
  }
}

/** Convenience factory. */
export function createBadge(host: HTMLElement, options: BadgeOptions): Badgecraft {
  return new Badgecraft(host, options)
}
