/**
 * Sizing for the page-wide WebGL canvas. Copying a badge out of it makes the
 * browser resolve and snapshot the whole canvas, so one large badge would slow
 * every later small one. Resizing reallocates the canvas, worth several copies.
 */

const STEP = 128
const MIN_SIZE = 256
const FIRST_PATIENCE = 8
const MAX_PATIENCE = 256

const roundUp = (size: number) => Math.max(MIN_SIZE, Math.ceil(size / STEP) * STEP)

export class CanvasSizer {
  /** Oversized draws in a row before shrinking. */
  private patience = FIRST_PATIENCE
  private oversized = 0
  private drawsSinceShrink = MAX_PATIENCE
  private lastLargeFrame?: number
  // Largest draw in the current oversized run.
  private width = MIN_SIZE
  private height = MIN_SIZE

  /** Make room for a `w` by `h` draw: grow at once, shrink once small draws persist. */
  fit(canvas: { width: number; height: number }, w: number, h: number, frame?: number): void {
    const width = roundUp(w)
    const height = roundUp(h)
    if (width > canvas.width || height > canvas.height) {
      // Only a quick regrowth suggests the last shrink was premature.
      if (this.drawsSinceShrink < MAX_PATIENCE) this.patience = Math.min(MAX_PATIENCE, this.patience * 2)
      this.drawsSinceShrink = MAX_PATIENCE
      this.lastLargeFrame = frame
      this.resize(canvas, Math.max(canvas.width, width), Math.max(canvas.height, height))
      return
    }
    if (this.drawsSinceShrink < MAX_PATIENCE && ++this.drawsSinceShrink === MAX_PATIENCE) {
      this.patience = FIRST_PATIENCE
    }
    this.width = Math.max(this.width, width)
    this.height = Math.max(this.height, height)
    if (this.width * this.height * 2 > canvas.width * canvas.height) {
      this.lastLargeFrame = frame
      this.restart()
    } else if (++this.oversized >= this.patience) {
      // A large badge can draw first in one batch and last in the next.
      // Wait for a whole scheduled frame without it, regardless of badge count.
      if (frame !== undefined && this.lastLargeFrame !== undefined && frame <= this.lastLargeFrame + 1) return
      this.drawsSinceShrink = 0
      this.resize(canvas, this.width, this.height)
    }
  }

  private resize(canvas: { width: number; height: number }, width: number, height: number): void {
    // Assigning either dimension reallocates, even when the value is unchanged.
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    this.restart()
  }

  private restart(): void {
    this.oversized = 0
    this.width = this.height = MIN_SIZE
  }
}
