// Visual check: serve the playground, render a page in headless Google Chrome, save a screenshot.
// usage: node scripts/shot.mjs <path?query> <out.png> [width] [height] [scale]
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'

const [path = '/', out = 'artifacts/shot.png', width = '1000', height = '1300', scale = '1'] = process.argv.slice(2)
const root = fileURLToPath(new URL('../playground', import.meta.url))
const server = await createServer({ configFile: `${root}/vite.config.ts`, logLevel: 'error', server: { port: 5199 } })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({
    viewport: { width: Number(width), height: Number(height) },
    deviceScaleFactor: Number(scale),
  })
  const logs = []
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && logs.push(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`))
  const t0 = Date.now()
  await page.goto(`http://localhost:5199${path}`)
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 }).catch(() => logs.push('timeout waiting for __ready'))
  const ms = Date.now() - t0
  if (process.env.ACTION) await page.evaluate(process.env.ACTION)
  await page.waitForTimeout(Number(process.env.SETTLE ?? 300))
  await page.screenshot({ path: out, fullPage: true })
  const info = await page.evaluate(() => {
    const c = document.createElement('canvas').getContext('webgl2')
    const dbg = c?.getExtension('WEBGL_debug_renderer_info')
    return dbg ? c.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown'
  })
  console.log(`ready in ${ms}ms · renderer: ${info}`)
  if (logs.length) console.log(logs.join('\n'))
} finally {
  await browser.close()
  await server.close()
}
