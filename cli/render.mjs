import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

/** Render SVG markup with the same WebGL2 renderer used by the browser library. */
export async function renderBadge(svg, options = {}) {
  const { size = 1024, format = 'png', background, imageQuality = 0.92,
    timeout = 60000, executablePath = process.env.BADGECRAFT_CHROME_PATH ?? process.env.METALLIC_BADGE_CHROME_PATH,
    sandbox = true, ...badgeOptions } = options
  if (typeof svg !== 'string' || !svg.trim().startsWith('<')) throw new Error('Expected SVG markup.')
  if (Buffer.byteLength(svg) > 10 * 1024 * 1024) throw new Error('SVG exceeds the 10 MiB input limit.')
  if (!Number.isInteger(size) || size < 16 || size > 2048) throw new Error('size must be an integer from 16 to 2048.')
  if (!['png', 'webp', 'jpeg'].includes(format)) throw new Error('format must be png, webp, or jpeg.')
  if (!Number.isFinite(timeout) || timeout < 100 || timeout > 300000) throw new Error('timeout must be from 100 to 300000 milliseconds.')
  if (!Number.isFinite(imageQuality) || imageQuality < 0 || imageQuality > 1) throw new Error('imageQuality must be from 0 to 1.')
  if (background !== undefined && typeof background !== 'string') throw new Error('background must be a CSS color.')
  // Image URLs are deliberately unsupported: conversions must not make network requests.
  if (badgeOptions.environment !== undefined && !['studio', 'soft', 'sunset', 'night', 'neon'].includes(badgeOptions.environment)) {
    throw new Error('environment must be studio, soft, sunset, night, or neon.')
  }
  const bundle = await readFile(new URL('../dist/cli-browser.js', import.meta.url), 'utf8')
  let browser
  try {
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : { channel: 'chrome' }),
      headless: true,
      chromiumSandbox: sandbox,
      timeout,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    })
  } catch (error) {
    throw new Error(`Could not start Google Chrome. Install Chrome or set BADGECRAFT_CHROME_PATH to its executable. In a container, configure Chrome sandboxing or explicitly pass --no-sandbox.\n${error.message}`, { cause: error })
  }
  let timer
  try {
    const render = async () => {
      const context = await browser.newContext({ viewport: { width: size, height: size }, deviceScaleFactor: 1, serviceWorkers: 'block' })
      // SVG styles can reference remote assets; never allow them to contact the network.
      await context.route(/^(https?|file|ftp):/i, (route) => route.abort())
      const page = await context.newPage()
      page.setDefaultTimeout(timeout)
      await page.setContent('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><div id="badge" style="width:100vw;height:100vh"></div></body></html>')
      await page.addScriptTag({ content: bundle })
      return page.evaluate(async ({ svg, badgeOptions, size, format, background, imageQuality }) => {
        const { Badgecraft, isSupported } = window.BadgecraftLibrary
        if (!isSupported()) throw new Error('WebGL2 is unavailable in Chrome. Enable software WebGL support; a flat SVG fallback is not an export.')
        if (background !== undefined && !CSS.supports('color', background)) throw new Error('background must be a valid CSS color.')
        const badge = new Badgecraft(document.getElementById('badge'), { ...badgeOptions, svg, idle: 'none', interaction: 'none' })
        try {
          await badge.ready
          // ready resolves after the initial pose is drawn. Serializing that
          // canvas here would encode an unused PNG before the actual export.
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = size
          const ctx = canvas.getContext('2d')
          if (format === 'jpeg') {
            ctx.fillStyle = '#ffffff'
            ctx.fillRect(0, 0, size, size)
          }
          if (background !== undefined) {
            ctx.fillStyle = background
            ctx.fillRect(0, 0, size, size)
          }
          ctx.drawImage(badge.canvas, 0, 0, size, size)
          // Detect failed/empty artwork before a background can hide it.
          const artwork = badge.canvas.getContext('2d').getImageData(0, 0, badge.canvas.width, badge.canvas.height).data
          let visible = false
          for (let i = 3; i < artwork.length; i += 4) if (artwork[i] > 0) { visible = true; break }
          if (!visible) throw new Error('The SVG produced no visible artwork.')
          const mime = `image/${format}`
          const data = canvas.toDataURL(mime, imageQuality)
          if (!data.startsWith(`data:${mime};base64,`)) throw new Error(`Chrome does not support ${format} export.`)
          return data.slice(data.indexOf(',') + 1)
        } finally {
          badge.destroy()
        }
      }, { svg, badgeOptions, size, format, background, imageQuality })
    }
    const data = await Promise.race([
      render(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Rendering timed out after ${timeout} ms.`)), timeout) }),
    ])
    return Buffer.from(data, 'base64')
  } finally {
    clearTimeout(timer)
    await browser.close()
  }
}
