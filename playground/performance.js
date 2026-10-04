// Development-only fixture. Internal fields let us drive a deterministic pose
// without pointer delivery, scheduler spring timing, or visibility affecting it.
import { Badgecraft } from '../src/index.ts'
import { Renderer } from '../src/render/renderer.ts'
import { samples } from './fixtures/samples.ts'

export function installDiagnostics() {
  const events = []
  const pending = []
  const gpu = []
  let phase = 'startup'
  let canvas
  let extension
  let gl
  let pass = 'environment'
  let locked = false
  let reliefDraw = 0
  let disjoint = 0
  const record = (name, start, extra = {}) => events.push({ phase, name, start, durationMs: performance.now() - start, ...extra })
  const wrap = (object, name, label, async = false) => {
    const original = object[name]
    object[name] = function (...args) {
      const start = performance.now()
      if (async) return original.apply(this, args).finally(() => record(label, start))
      try { return original.apply(this, args) } finally { record(label, start) }
    }
  }
  const originalInit = Renderer.prototype.init
  Renderer.prototype.init = function (...args) {
    canvas = this.canvas
    gl = this.gl
    extension = gl.getExtension('EXT_disjoint_timer_query_webgl2')
    const start = performance.now()
    try { return originalInit.apply(this, args) } finally { record('renderer.init.cpuWall', start) }
  }
  wrap(Renderer.prototype, 'buildEnvironment', 'environment.ready.wall', true)
  wrap(Renderer.prototype, 'createBadgeTextures', 'meshAndUpload.cpuWall')
  wrap(Renderer.prototype, 'texture', 'textureUpload.cpuWall')
  wrap(Renderer.prototype, 'setMaterials', 'materials.cpuWall')
  wrap(Renderer.prototype, 'draw', 'drawIncludingCopy.cpuWall')
  const originalDraw = Renderer.prototype.draw
  Renderer.prototype.draw = function (...args) {
    pass = 'badge'
    locked = args[0].locked
    reliefDraw = 0
    try { return originalDraw.apply(this, args) } finally { pass = 'environment' }
  }
  const originalCopy = CanvasRenderingContext2D.prototype.drawImage
  CanvasRenderingContext2D.prototype.drawImage = function (...args) {
    if (args[0] !== canvas) return originalCopy.apply(this, args)
    const start = performance.now()
    try { return originalCopy.apply(this, args) } finally { record('canvasCopy.cpuWall', start) }
  }
  for (const method of ['drawElements', 'drawArrays']) {
    const original = WebGL2RenderingContext.prototype[method]
    WebGL2RenderingContext.prototype[method] = function (...args) {
      if (this !== gl) return original.apply(this, args)
      const count = method === 'drawElements' ? args[1] : args[2]
      const label = pass === 'environment' ? 'environment' : args[2] === gl.UNSIGNED_SHORT ? 'shadow'
        : `relief.${locked ? 'front' : ['back', 'front', 'wall'][reliefDraw++]}`
      const query = extension ? gl.createQuery() : null
      if (query) gl.beginQuery(extension.TIME_ELAPSED_EXT, query)
      const start = performance.now()
      try { return original.apply(this, args) } finally {
        record(`${label}.submit.cpuWall`, start, { triangles: count / 3 })
        if (query) {
          gl.endQuery(extension.TIME_ELAPSED_EXT)
          pending.push({ query, name: label, phase })
        }
      }
    }
  }
  // Diagnostic-only worker shim: measure synchronous bake execution inside
  // the worker separately from queue/transport/main-thread delivery delays.
  const NativeWorker = Worker
  globalThis.Worker = class extends NativeWorker {
    constructor(url, options) {
      const code = `importScripts(${JSON.stringify(String(url))});
        const handler = self.onmessage, post = self.postMessage;
        let start;
        self.postMessage = function(data, ...args) {
          data.__profileBakeMs = performance.now() - start;
          return post.call(self, data, ...args);
        };
        self.onmessage = function(event) { start = performance.now(); return handler(event); };`
      const shim = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
      super(shim, options)
      URL.revokeObjectURL(shim)
      this.jobs = new Map()
      // Register before the library's handler so its downstream mesh work
      // cannot inflate the observed worker round-trip duration.
      // This is a dedicated Worker, not a Window; cross-window origins do not apply.
      // react-doctor-disable-next-line react-doctor/postmessage-origin-risk
      this.addEventListener('message', event => {
        const job = this.jobs.get(event.data.id)
        if (!job) return
        const durationMs = performance.now() - job.start
        events.push({ phase: job.phase, name: 'worker.roundTrip.wall', start: job.start, durationMs })
        if (Number.isFinite(event.data.__profileBakeMs)) events.push({ phase: job.phase, name: 'worker.bake.cpuWall', start: job.start, durationMs: event.data.__profileBakeMs })
        this.jobs.delete(event.data.id)
      })
    }
    postMessage(message, ...args) {
      if (message?.input && message.id !== undefined) this.jobs.set(message.id, { start: performance.now(), phase })
      return super.postMessage(message, ...args)
    }
  }
  const phases = [{ name: phase, start: performance.now() }]
  const phaseAt = time => phases.findLast(p => p.start <= time)?.name ?? 'startup'
  const collectLongTasks = entries => entries.forEach(entry => events.push({ phase: phaseAt(entry.startTime), name: 'longtask', start: entry.startTime, durationMs: entry.duration }))
  const observer = PerformanceObserver.supportedEntryTypes.includes('longtask')
    ? new PerformanceObserver(list => collectLongTasks(list.getEntries())) : null
  observer?.observe({ type: 'longtask', buffered: true })
  return {
    setPhase(value) { phase = value; phases.push({ name: phase, start: performance.now() }) },
    async finish() {
      const deadline = performance.now() + 5000
      while (pending.length && performance.now() < deadline) {
        // Query availability only changes after yielding to the browser.
        await new Promise(resolve => setTimeout(resolve, 10))
        if (gl.getParameter(extension.GPU_DISJOINT_EXT)) {
          disjoint += pending.length
          for (const { query } of pending) gl.deleteQuery(query)
          pending.length = 0
          break
        }
        for (let i = pending.length - 1; i >= 0; i--) {
          const item = pending[i]
          if (!gl.getQueryParameter(item.query, gl.QUERY_RESULT_AVAILABLE)) continue
          gpu.push({ name: item.name, phase: item.phase, durationMs: gl.getQueryParameter(item.query, gl.QUERY_RESULT) / 1e6 })
          gl.deleteQuery(item.query)
          pending.splice(i, 1)
        }
      }
      const timedOut = pending.length
      for (const { query } of pending) gl.deleteQuery(query)
      pending.length = 0
      if (observer) { collectLongTasks(observer.takeRecords()); observer.disconnect() }
      return { events, gpu, gpuTimerSupported: !!extension, discardedDisjointQueries: disjoint, timedOutQueries: timedOut }
    },
  }
}

let badges = []
export async function setup({ count, size }) {
  const start = performance.now()
  const grid = document.getElementById('grid')
  // Construct all hosts before badges to avoid mixing layout invalidation into
  // every constructor. This fixture measures the library, not gallery UI code.
  const hosts = Array.from({ length: count }, () => {
    const host = document.createElement('div')
    host.style.cssText = `width:${size}px;height:${size}px`
    grid.appendChild(host)
    return host
  })
  badges = hosts.map((host, i) => new Badgecraft(host, { ...samples[i % samples.length].options }))
  await Promise.all(badges.map(b => b.ready))
  const readyMs = performance.now() - start
  const renderer = badges[0].renderer
  if (!renderer || renderer.contextLost) throw new Error('Working WebGL2 required')
  const gl = renderer.gl
  const extension = gl.getExtension('WEBGL_debug_renderer_info')
  return { readyMs, gpu: extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    canvases: badges.length, outputSize: [badges[0].canvas.width, badges[0].canvas.height],
    mapSizes: [...new Set(badges.map(b => b.maps.textures.size))] }
}

const frame = () => new Promise(requestAnimationFrame)
export async function runFrames({ frames = 60, warmup = 15, synchronize = false } = {}) {
  const samples = []
  const gl = badges[0].renderer.gl
  const pixel = new Uint8Array(4)
  let previous
  for (let i = -warmup; i < frames; i++) {
    const timestamp = await frame()
    const start = performance.now()
    for (const badge of badges) {
      badge.visible = true
      badge.resolved.render.pose.yaw = -8 + Math.sin(i * 0.15) * 16
      badge.renderNow()
    }
    const submitMs = performance.now() - start
    let syncMs = null
    if (synchronize) {
      const syncStart = performance.now()
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      syncMs = performance.now() - syncStart
    }
    if (i >= 0) samples.push({ submitMs, syncMs, totalMs: performance.now() - start, rafIntervalMs: timestamp - previous })
    previous = timestamp
  }
  return samples
}

export function checkErrors() {
  const gl = badges[0].renderer.gl
  if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL error during performance run')
}
