// Compare texture filtering against a supersampled reference using identical
// baked maps and geometry. Run separately from performance measurements.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'
import { mkdir, writeFile } from 'node:fs/promises'
const root = fileURLToPath(new URL('../playground', import.meta.url))
const output = process.argv[2] || 'artifacts/filter-quality'
const server = await createServer({ configFile: `${root}/vite.config.ts`, logLevel: 'error', server: { port: 5194, strictPort: true, hmr: false } })
let browser
try {
  await mkdir(output, { recursive: true })
  await server.listen()
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
  const page = await browser.newPage({ viewport: { width: 1400, height: 1100 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto('http://localhost:5194/gallery.html?size=160')
  await page.waitForFunction(() => window.__ready)
  const result = await page.evaluate(() => {
    const badges = window.__badges.slice(0, -1) // locked artwork has no material shading
    const renderer = badges[0].renderer
    const gl = renderer.gl
    const ext = gl.getExtension('EXT_texture_filter_anisotropic')
    if (!ext) throw new Error('Quality comparison requires anisotropic filtering support')
    const level = Math.min(2, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT))
    for (const badge of badges) {
      for (const key of ['surface', 'albedo', 'weights']) {
        gl.bindTexture(gl.TEXTURE_2D, badge.maps.textures[key])
        if (gl.getTexParameter(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT) !== level) {
          throw new Error(`Incorrect filtering cap on ${key}`)
        }
      }
    }
    const draw = renderer.draw.bind(renderer)
    let params
    renderer.draw = (p, target) => { params = p; draw(p, target) }
    const canvas = size => { const c = document.createElement('canvas'); c.width = c.height = size; return c.getContext('2d') }
    const low = canvas(160), high = canvas(1280), reference = canvas(160)
    const pixels = ctx => ctx.getImageData(0, 0, 160, 160).data
    const mse = (a, b) => {
      let sum = 0
      for (let i = 0; i < a.length; i += 4) {
        for (let c = 0; c < 3; c++) sum += (a[i+c]*a[i+3]/255 - b[i+c]*b[i+3]/255)**2
        sum += (a[i+3]-b[i+3])**2
      }
      return sum/a.length
    }
    const cases = []
    for (const yaw of [45, 65, 80]) for (const [index, badge] of badges.entries()) {
      badge.visible = true
      badge.resolved.render.pose = { pitch: -20, yaw, roll: 12 }
      badge.renderNow()
      const filter = value => {
        for (const key of ['surface', 'albedo', 'weights']) {
          gl.bindTexture(gl.TEXTURE_2D, params.maps[key])
          gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, value)
        }
      }
      filter(1)
      draw(params, low)
      const before = pixels(low)
      filter(level)
      draw(params, low)
      const after = pixels(low)
      // Keep the reference independent of the candidate filtering mode.
      filter(1)
      draw({ ...params, width: 1280, height: 1280 }, high)
      filter(level)
      reference.clearRect(0, 0, 160, 160)
      reference.imageSmoothingQuality = 'high'
      reference.drawImage(high.canvas, 0, 0, 160, 160)
      const ref = pixels(reference)
      cases.push({ index, yaw, beforeMse: mse(before, ref), afterMse: mse(after, ref) })
      if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL error during filtering comparison')
    }
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    return { level, cases, renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) }
  })
  if (errors.length) throw new Error(errors.join('\n'))
  const before = result.cases.reduce((s, c) => s + c.beforeMse, 0)
  const after = result.cases.reduce((s, c) => s + c.afterMse, 0)
  result.errorReductionPercent = (1 - after / before) * 100
  result.browser = browser.version()
  await writeFile(`${output}/report.json`, JSON.stringify(result, null, 2) + '\n')
  console.log(JSON.stringify(result, null, 2))
  if (after >= before) throw new Error('Filtering did not improve aggregate reference error')
} finally {
  await browser?.close()
  await server.close()
}
