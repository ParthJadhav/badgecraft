import { Badgecraft, type BadgeOptions } from 'badgecraft'

/**
 * Render an independent, exactly sized badge in its resting pose, even while
 * the live preview is spinning or a new bake is still pending.
 */
export async function exportPng(options: BadgeOptions, size: number): Promise<void> {
  const host = document.createElement('div')
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${size}px;height:${size}px;pointer-events:none`
  host.setAttribute('aria-hidden', 'true')
  document.body.append(host)
  let badge: Badgecraft | undefined
  try {
    badge = new Badgecraft(host, { ...options, interaction: 'none', idle: 'none' })
    await badge.ready
    // The backing canvas follows display DPR. Resample to an exact output size
    // so a 1024px export stays 1024px on Retina displays too.
    const output = document.createElement('canvas')
    output.width = output.height = size
    const context = output.getContext('2d')
    if (!context) throw new Error('A 2D canvas is unavailable.')
    context.drawImage(badge.canvas, 0, 0, size, size)
    const blob = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('The browser could not create an image.')
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `badgecraft-${size}.png`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } finally {
    badge?.destroy()
    host.remove()
  }
}
