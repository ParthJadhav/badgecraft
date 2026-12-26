import type { ScheduledDraw } from './render/renderer'

/** One requestAnimationFrame loop for every badge on the page. */
export interface FrameTask {
  /** Advance by `dt` seconds. Return true to keep receiving frames. */
  frame(dt: number, now: number): boolean
}

// The WebGL drawing buffer is only reusable within this synchronous loop.
export let drawBatch: { previous?: ScheduledDraw } | undefined

/** Detach any in-progress draw too, in case drawing re-entered the renderer. */
export function resetDrawBatch(): void {
  if (drawBatch) drawBatch = {}
}

const active = new Set<FrameTask>()
// Tasks that asked for another frame while being ticked (e.g. `spin()` from an onReady handler).
const rescheduled = new Set<FrameTask>()
let raf = 0
let last = 0
let ticking = false
let frameId = 0

/** Draws outside the scheduler (e.g. exports) don't belong to a batch. */
export function currentFrame(): number | undefined {
  return ticking ? frameId : undefined
}

function tick(now: number): void {
  raf = 0
  frameId++
  ticking = true
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60
  last = now
  rescheduled.clear()
  drawBatch = {}
  try {
    for (const task of [...active]) {
      // Earlier callbacks can destroy or unschedule another task in this batch.
      if (!active.has(task)) continue
      let keep = false
      try {
        keep = task.frame(dt, now)
      } catch (error) {
        resetDrawBatch()
        console.error(error)
      }
      if (!keep && !rescheduled.has(task)) active.delete(task)
    }
  } finally {
    drawBatch = undefined
    rescheduled.clear()
    ticking = false
  }
  if (active.size > 0) raf = requestAnimationFrame(tick)
  else last = 0
}

export function schedule(task: FrameTask): void {
  active.add(task)
  if (ticking) {
    rescheduled.add(task)
    return
  }
  if (!raf && typeof requestAnimationFrame !== 'undefined') raf = requestAnimationFrame(tick)
}

export function unschedule(task: FrameTask): void {
  resetDrawBatch()
  active.delete(task)
  rescheduled.delete(task)
}
