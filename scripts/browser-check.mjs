// End-to-end checks in a real browser (headless Google Chrome via Playwright).
// Serves the playground with Vite and asserts on rendered pixels and behaviour.
import { chromeFlags, launchChrome, servePlayground, waitForCanvasPixels } from './lib/browser.mjs'

const { server, url: base } = await servePlayground()
const browser = await launchChrome(chromeFlags.gpuOrSoftware)

let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures++
}

async function open(path, init) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  if (init) await page.addInitScript(init)
  await page.goto(base + path)
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 })
  await page.waitForTimeout(150)
  return { page, errors }
}

/** Opaque pixel count and mean colour of every badge canvas on the page. */
const canvasStats = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('canvas')].map((c) => {
      const ctx = c.getContext('2d')
      if (!ctx || !c.width) return { opaque: 0, r: 0, g: 0, b: 0, w: c.width, sig: '' }
      const d = ctx.getImageData(0, 0, c.width, c.height).data
      let opaque = 0
      let r = 0
      let g = 0
      let b = 0
      let sig = 0
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 200) {
          opaque++
          r += d[i]
          g += d[i + 1]
          b += d[i + 2]
        }
        sig = (sig * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) % 1000000007
      }
      return { opaque: opaque / (c.width * c.height), r: r / opaque, g: g / opaque, b: b / opaque, w: c.width, sig: String(sig) }
    }),
  )

const shadowStats = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('badge-craft')].map((el) => {
      const c = el.shadowRoot.querySelector('canvas')
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      let opaque = 0
      let r = 0
      let b = 0
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) (opaque++, (r += d[i]), (b += d[i + 2]))
      return { opaque: opaque / (c.width * c.height), r: r / opaque, b: b / opaque }
    }),
  )

try {
  // 1. Gallery renders every badge.
  {
    const t0 = Date.now()
    const { page, errors } = await open('/gallery.html')
    const stats = await canvasStats(page)
    check('gallery: all badges drawn', stats.length >= 9 && stats.every((s) => s.opaque > 0.08), stats.map((s) => s.opaque.toFixed(2)).join(' '))
    check('gallery: no console errors', errors.length === 0, errors.join(' | '))
    check('gallery: ready quickly', Date.now() - t0 < 8000, `${Date.now() - t0}ms`)
    const locked = stats[stats.length - 1]
    check('locked badge is neutral grey', Math.abs(locked.r - locked.b) < 12 && locked.r < 110, `rgb ${locked.r.toFixed(0)},${locked.g.toFixed(0)},${locked.b.toFixed(0)}`)

    // Tilt: hovering changes the pixels, leaving restores them.
    const first = page.locator('canvas').first()
    const before = await first.evaluate((canvas) => canvas.toDataURL())
    const box = await first.boundingBox()
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.2)
    check('tilt on hover changes the render', await waitForCanvasPixels(page, 'canvas', before, 'change'))
    await page.mouse.move(5, 5)
    check('tilt springs back when the pointer leaves', await waitForCanvasPixels(page, 'canvas', before, 'match'))
    await page.close()
  }

  // 2. Edge cases.
  {
    const { page } = await open('/test.html')
    const results = await page.evaluate(() => window.__results)
    for (const [name, { expectError, result }] of Object.entries(results)) {
      check(`edge case ${name}`, expectError ? result.startsWith('error') : result === 'ready', result)
    }
    await page.close()
  }

  // 3. Studio: drag spins, options update live, PNG export works.
  {
    const { page, errors } = await open('/studio.html')
    const canvas = page.locator('#hero canvas')
    const box = await canvas.boundingBox()
    // Ready means first drawn, not at rest: let the preview settle before taking the reference.
    let s0 = (await canvasStats(page))[0]
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(250)
      const next = (await canvasStats(page))[0]
      if (next.sig === s0.sig) break
      s0 = next
    }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 6 })
    await page.waitForTimeout(50)
    const s1 = (await canvasStats(page))[0]
    await page.mouse.up()
    check('drag rotates the badge', s1.sig !== s0.sig)
    let settled = false
    for (let i = 0; i < 40 && !settled; i++) {
      await page.waitForTimeout(250)
      settled = (await canvasStats(page))[0].sig === s0.sig
    }
    check('badge settles face-forward after a drag', settled)

    await page.getByRole('group', { name: /^Metal/ }).getByRole('radio', { name: 'Silver', exact: true }).check()
    await page.waitForTimeout(300)
    const silver = (await canvasStats(page))[0]
    check('changing metal preset re-renders', silver.sig !== s0.sig)

    const png = await page.evaluate(() => document.querySelector('#hero canvas').toDataURL().length)
    check('toDataURL exports an image', png > 10000, `${png} chars`)
    check('studio: no console errors', errors.length === 0, errors.join(' | '))
    await page.close()
  }

  // 4. React binding (StrictMode) updates props.
  {
    const { page, errors } = await open('/react.html')
    const s0 = await canvasStats(page)
    check('react: three badges drawn', s0.length === 3 && s0.every((s) => s.opaque > 0.08))
    await page.getByRole('button', { name: 'silver' }).click()
    await page.waitForTimeout(300)
    const s1 = await canvasStats(page)
    const sat = (s) => Math.max(s.r, s.g, s.b) - Math.min(s.r, s.g, s.b)
    check('react: metal prop change applies', sat(s1[1]) < sat(s0[1]), `saturation ${sat(s0[1]).toFixed(0)} → ${sat(s1[1]).toFixed(0)}`)
    await page.getByRole('button', { name: 'lock' }).click()
    await page.waitForTimeout(300)
    const s2 = await canvasStats(page)
    // Locked badges render in the flat, dark, neutral locked colour whatever the artwork's shape.
    check('react: locked prop applies', s2[0].sig !== s1[0].sig && s2[0].r < s1[0].r * 0.6 && sat(s2[0]) < 12, `mean red ${s1[0].r.toFixed(0)} → ${s2[0].r.toFixed(0)}, saturation ${sat(s2[0]).toFixed(0)}`)
    check('react: no console errors', errors.length === 0, errors.join(' | '))
    await page.close()
  }

  // 5. Vue binding.
  {
    const { page, errors } = await open('/vue.html')
    const s0 = await canvasStats(page)
    check('vue: three badges drawn', s0.length === 3 && s0.every((s) => s.opaque > 0.08))
    await page.selectOption('select', 'sunset')
    await page.waitForTimeout(500)
    const s1 = await canvasStats(page)
    check('vue: environment prop change applies', s1[1].sig !== s0[1].sig)
    check('vue: no console errors', errors.length === 0, errors.join(' | '))
    await page.close()
  }

  // 6. Custom element: attributes are live.
  {
    const { page, errors } = await open('/element.html')
    const s0 = await shadowStats(page)
    check('element: three badges drawn', s0.length === 3 && s0.every((s) => s.opaque > 0.08))
    await page.evaluate(() => document.querySelector('badge-craft').setAttribute('metal', 'silver'))
    await page.waitForTimeout(400)
    const s1 = await shadowStats(page)
    check('element: attribute change applies', s1[0].r !== s0[0].r)
    check('element: no console errors', errors.length === 0, errors.join(' | '))
    await page.close()
  }

  // 7. Without WebGL2 the artwork is still shown (flat fallback).
  {
    const { page } = await open('/gallery.html?only=rainbow,star', () => {
      const orig = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        return type === 'webgl2' ? null : orig.call(this, type, ...rest)
      }
    })
    const stats = await canvasStats(page)
    check('fallback without WebGL2 draws the SVG', stats.every((s) => s.opaque > 0.05), stats.map((s) => s.opaque.toFixed(2)).join(' '))
    await page.close()
  }

  // 8. Regressions found in code review.
  {
    const { page, errors } = await open('/test.html')
    const results = await page.evaluate(async () => {
      const Badge = Object.values(window.__cases)[0].constructor
      const out = {}
      const sigOf = (canvas) => {
        const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        let sig = 0
        for (let i = 0; i < d.length; i += 4) sig = (sig * 31 + d[i] + d[i + 1] * 3) % 1000000007
        return sig
      }
      const wait = (ms) => new Promise((r) => setTimeout(r, ms))

      // spin() from inside onReady must animate (the scheduler used to drop it).
      const a = document.createElement('div')
      a.style.cssText = 'width:120px;height:120px'
      document.body.appendChild(a)
      let first = 0
      const spinner = new Badge(a, {
        svg: '/fixtures/svgs/lightning.svg',
        onReady: () => {
          first = sigOf(a.querySelector('canvas'))
          spinner.spin()
        },
      })
      const throwsNamed = (fn, name) => {
        try { fn() } catch (error) { return error.name === name }
        return false
      }
      const sample = () => spinner.renderFrame({ pitch: 0, yaw: 25 })
      out.unready = throwsNamed(sample, 'InvalidStateError')
      await spinner.ready
      await wait(300)
      out.spinFromReady = sigOf(a.querySelector('canvas')) !== first

      const start = sigOf(sample())
      spinner.glint()
      const frames = new Set()
      for (let i = 0; i < 60; i++) {
        frames.add(sigOf(spinner.renderFrame({ yaw: i * 6 - 180 })))
      }
      await wait(80)
      out.repeatable = start === sigOf(sample()) && frames.size > 30 && sample() === spinner.canvas
      out.aborted = throwsNamed(() => spinner.renderFrame({}, AbortSignal.abort()), 'AbortError')
      spinner.destroy()
      out.destroyed = throwsNamed(sample, 'InvalidStateError')

      // A host created while hidden keeps its stylesheet size.
      const style = document.createElement('style')
      style.textContent = '.sized { width: 180px; height: 180px; }'
      document.head.appendChild(style)
      const wrap = document.createElement('div')
      wrap.hidden = true
      const b = document.createElement('div')
      b.className = 'sized'
      wrap.appendChild(b)
      document.body.appendChild(wrap)
      const hidden = new Badge(b, { svg: '/fixtures/svgs/star.svg' })
      wrap.hidden = false
      await hidden.ready
      out.hiddenHostWidth = b.getBoundingClientRect().width

      // Changing an image environment's intensity re-lights the badge.
      const c = document.createElement('div')
      c.style.cssText = 'width:120px;height:120px'
      document.body.appendChild(c)
      const lit = new Badge(c, { svg: '/fixtures/svgs/lightning.svg', environment: { url: '/env/studio.hdr', intensity: 1 } })
      await lit.ready
      const dim = sigOf(c.querySelector('canvas'))
      lit.update({ environment: { url: '/env/studio.hdr', intensity: 3 } })
      await wait(600)
      out.envIntensity = sigOf(c.querySelector('canvas')) !== dim

      // `ready` rejects when the artwork is invalid.
      const d = document.createElement('div')
      d.style.cssText = 'width:80px;height:80px'
      document.body.appendChild(d)
      const broken = new Badge(d, { svg: '<svg><path', onError: () => {} })
      out.readyRejects = await broken.ready.then(() => false, () => true)
      return out
    })
    check('spin() from onReady animates', results.spinFromReady)
    check('renderFrame is independent of spin and glint across 60 samples', results.repeatable)
    check('renderFrame rejects unready, aborted and destroyed calls', results.unready && results.aborted && results.destroyed)
    check('host created while hidden keeps its CSS size', results.hiddenHostWidth === 180, `${results.hiddenHostWidth}px`)
    check('image environment intensity change applies', results.envIntensity)
    check('ready rejects for invalid artwork', results.readyRejects)
    check('regressions: no console errors', errors.length === 0, errors.join(' | '))
    await page.close()
  }

  // 9. Custom element: inline SVG containing &nbsp; still parses.
  {
    const page = await browser.newPage()
    await page.goto(`${base}/element.html`)
    await page.waitForFunction(() => window.__ready === true)
    const ok = await page.evaluate(async () => {
      const el = document.createElement('badge-craft')
      el.innerHTML = '<svg viewBox="0 0 10 10"><text x="1" y="8" font-size="8" fill="#fc0">A&nbsp;</text><circle cx="5" cy="5" r="4" fill="none" stroke="#fff"/></svg>'
      document.body.appendChild(el)
      return el.ready.then(() => true, (e) => e.message)
    })
    check('element: inline SVG with &nbsp; renders', ok === true, String(ok))
    await page.close()
  }

  // 10. Without WebGL2, the fallback survives resizes.
  {
    const { page } = await open('/gallery.html?only=rainbow', () => {
      const orig = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        return type === 'webgl2' ? null : orig.call(this, type, ...rest)
      }
    })
    await page.evaluate(() => {
      const host = document.querySelector('.badge')
      host.style.width = host.style.height = '215px'
    })
    await page.waitForTimeout(300)
    const stats = await canvasStats(page)
    check('fallback redraws after resize', stats[0].opaque > 0.05, stats[0].opaque.toFixed(2))
    await page.close()
  }

  // Filtering remains optional on devices without the extension.
  {
    const { page, errors } = await open('/gallery.html', () => {
      const get = WebGL2RenderingContext.prototype.getExtension
      WebGL2RenderingContext.prototype.getExtension = function (name) {
        return name === 'EXT_texture_filter_anisotropic' ? null : get.call(this, name)
      }
    })
    const stats = await canvasStats(page)
    check('badges render without anisotropic filtering', stats.length >= 9 && stats.every(s => s.opaque > 0.08))
    const ok = await page.evaluate(() => {
      const gl = window.__badges[0].renderer.gl
      return gl.getError() === gl.NO_ERROR
    })
    check('filtering fallback has no WebGL or console errors', ok && errors.length === 0, errors.join(' | '))
    await page.close()
  }

  // 11. Many badges share one context.
  {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
    await page.addInitScript(() => {
      window.__webglContexts = 0
      window.__drawCalls = 0
      const seen = new WeakSet()
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        const result = get.call(this, type, ...args)
        if (type === 'webgl2' && result && !seen.has(this)) {
          seen.add(this)
          window.__webglContexts++
        }
        return result
      }
      const draw = WebGL2RenderingContext.prototype.drawElements
      WebGL2RenderingContext.prototype.drawElements = function (...args) {
        window.__drawCalls++
        return draw.apply(this, args)
      }
    })
    const t0 = Date.now()
    await page.goto(`${base}/gallery.html?size=110`)
    await page.waitForFunction(() => window.__ready === true)
    const count = await page.evaluate(async () => {
      const grid = document.getElementById('grid')
      const proto = window.__badges[0].constructor
      const svgs = ['/fixtures/svgs/rainbow.svg', '/fixtures/svgs/parks.svg', '/fixtures/svgs/lightning.svg', '/fixtures/svgs/trophy.svg', '/fixtures/svgs/heart.svg', '/fixtures/svgs/planet.svg']
      const all = []
      for (let i = 0; i < 48; i++) {
        const host = document.createElement('div')
        host.style.width = host.style.height = '110px'
        grid.appendChild(host)
        const b = new proto(host, { svg: svgs[i % svgs.length], metal: ['gold', 'silver', 'rose-gold', 'copper'][i % 4] })
        all.push(b.ready)
      }
      await Promise.all(all)
      return document.querySelectorAll('canvas').length
    })
    const contexts = await page.evaluate(() => window.__webglContexts)
    check('57 badges render with a single WebGL context', count >= 57 && contexts === 1, `${count} canvases, ${contexts} context in ${Date.now() - t0}ms`)
    await page.waitForTimeout(300)
    const draws = await page.evaluate(() => window.__drawCalls)
    await page.waitForTimeout(300)
    check('settled badges stop drawing', draws > 0 && draws === await page.evaluate(() => window.__drawCalls))
    await page.close()
  }
} catch (error) {
  failures++
  console.error(error)
} finally {
  await browser.close()
  await server.close()
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall browser checks passed')
process.exit(failures ? 1 : 0)
