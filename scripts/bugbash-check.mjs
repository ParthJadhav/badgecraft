// Adversarial API/lifecycle checks in installed Google Chrome.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromeFlags, launchChrome, servePlayground } from './lib/browser.mjs'

const { server, url: base } = await servePlayground()
let browser
let failures = 0
async function check(name, fn, fallback = false) {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  let timeout
  try {
    if (fallback) await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function(type, ...args) { return type === 'webgl2' ? null : get.call(this, type, ...args) }
    })
    // Keep a fresh browser context for each case without rendering the
    // unrelated edge-case gallery that browser-check exercises separately.
    await page.goto(`${base}/bugbash.html`)
    await page.evaluate(async (srcBase) => {
      window.srcBase = srcBase
      window.Badge = (await import(srcBase + 'index.ts')).Badgecraft
      window.wait = ms => new Promise(r => setTimeout(r, ms))
      window.nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r)))
      window.settle = promise => Promise.race([promise.then(() => 'ready', () => 'rejected'), wait(1500).then(() => 'pending')])
      window.art = '<svg viewBox="0 0 20 10"><rect width="20" height="10" fill="currentColor"/></svg>'
      window.make = options => {
        const host = document.createElement('div')
        host.style.cssText = 'width:100px;height:100px'
        document.body.append(host)
        return new Badge(host, { svg: art, onError() {}, ...options })
      }
    }, '/@fs' + fileURLToPath(new URL('../src/', import.meta.url)))
    assert.equal(await Promise.race([page.evaluate(fn), new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('check timed out')), 10000) })]), true)
    await page.waitForTimeout(30)
    assert.deepEqual(errors, [], 'uncaught browser errors')
    console.log(`✓ ${name}`)
  } catch(e) { failures++; console.error(`✗ ${name}: ${e.message}`) }
  finally { clearTimeout(timeout); await page.close() }
}
try {
  browser = await launchChrome(chromeFlags.gpuOrSoftware)
  await check('destroy settles pending ready', async () => { const b = make(); b.destroy(); return await settle(b.ready) === 'rejected' })
  await check('destroy suppresses late load errors', async () => {
    let errors = 0
    const b = make({ svg: '<svg><path', quality: 64, onError() { errors++ } })
    b.update({ svg: '<svg><invalid' }); b.destroy(); await wait(100)
    return errors === 0
  })
  await check('one-pixel badges become ready', async () => { const b = make(); b.host.style.width = b.host.style.height = '1px'; return await settle(b.ready) === 'ready' })
  await check('NaN quality cannot break rendering', async () => { const b = make({ quality: NaN }); return await settle(b.ready) === 'ready' })
  await check('pillow depth is drawn independently on shared maps', async () => {
    const shallow = { profile: 'pillow', depth: 0.01 }
    const deep = { profile: 'pillow', depth: 0.16 }
    const a = make({ relief: shallow })
    const b = make({ relief: deep })
    await Promise.all([a.ready, b.ready])
    const before = a.toDataURL()
    const after = b.toDataURL()
    if (before === after || a.maps.value !== b.maps.value) return false
    const token = a.bakeToken
    a.update({ relief: deep })
    if (a.bakeToken !== token || a.toDataURL() !== after) return false
    a.update({ relief: shallow })
    await nextFrame()
    return a.canvas.toDataURL() === before && b.toDataURL() === after
  })
  await check('depth stays with the displayed profile until replacement maps arrive', async () => {
    const pillow = { profile: 'pillow', depth: 0.15 }
    const b = make({ relief: pillow })
    await b.ready
    const original = b.toDataURL()
    b.update({ relief: { profile: 'round', depth: 0.02 } })
    if (b.toDataURL() !== original) return false
    while (b.pendingSize) await nextFrame()
    const round = b.toDataURL()
    if (round === original) return false

    let finish
    window.fetch = () => new Promise(resolve => { finish = () => resolve(new Response(art)) })
    b.update({ svg: '/slow.svg', relief: { ...pillow, depth: 0.08 } })
    const token = b.bakeToken
    b.update({ relief: pillow })
    if (b.toDataURL() !== round || b.bakeToken !== token) return false
    finish()
    while (b.pendingSize) await nextFrame()
    if (b.toDataURL() !== original) return false

    // Another URL can resolve to the maps already on screen.
    b.update({ svg: '/alias.svg', relief: { ...pillow, depth: 0.08 } })
    if (b.toDataURL() !== original) return false
    finish()
    while (b.pendingSize) await nextFrame()
    return b.toDataURL() !== original
  })
  await check('invalid spin cannot poison motion state', async () => { const b = make(); await b.ready; b.spin(NaN); b.frame(1/60); return Number.isFinite(b.yaw.x) && Number.isFinite(b.yaw.target) })
  await check('drag cancellation on interaction update', async () => {
    const b = make({ interaction: 'drag' }); await b.ready
    b.drag = { id: 99, x: 0, y: 0, yaw: 0, pitch: 0, t: performance.now(), vx: 500 }
    b.update({ interaction: 'none' }); return b.drag === null && !b.coasting
  })
  await check('SVG preparation does not execute event handlers', async () => {
    window.__svgExecuted = false
    const b = make({ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="data:image/png;base64,broken" onerror="window.__svgExecuted=true"/><circle r="4" cx="5" cy="5"/></svg>' })
    await settle(b.ready); await wait(150); return !window.__svgExecuted
  })
  await check('shared live SVG reads preserve each synchronous edit', async () => {
    const { loadSvgSource } = await import(srcBase + 'svg/load.ts')
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
      <text>${'a'.repeat(4096)}</text><!--note--><rect x="2" width="5" height="8"/></svg>`
    const template = document.createElement('template')
    template.innerHTML = markup
    const svg = template.content.firstElementChild
    const rect = svg.lastElementChild
    const xml = new XMLSerializer()
    let calls = 0
    const serialize = XMLSerializer.prototype.serializeToString
    XMLSerializer.prototype.serializeToString = function (node) {
      if (node === svg) calls++
      return serialize.call(this, node)
    }
    await Promise.all(Array.from({ length: 8 }, () => loadSvgSource(svg)))
    await loadSvgSource(svg)
    if (calls !== 4) return false // The next microtask must start fresh.
    const edits = [
      () => { rect.x.baseVal.value++ },
      () => { svg.viewBox.baseVal.width++ },
      () => { rect.removeAttribute('width'); rect.setAttribute('width', '5') },
      () => { svg.querySelector('text').firstChild.data += '!' },
      () => { rect.previousSibling.data = 'edited' },
      () => { rect.style.fill = 'blue' },
      () => rect.remove(),
    ]
    for (const edit of edits) {
      const before = serialize.call(xml, svg)
      calls = 0
      const reads = Array.from({ length: 8 }, () => loadSvgSource(svg))
      if (calls !== 3) return false
      edit()
      // Read before asking the serializer for the expected value. SVG baseVal
      // writes can be lazy and need not enqueue an attribute mutation.
      const after = loadSvgSource(svg)
      const expected = serialize.call(xml, svg)
      if (expected === before || await after !== expected || (await Promise.all(reads)).some(s => s !== before)) return false
    }
    return true
  })
  await check('live SVG snapshots skip embedded HTML and tolerate unavailable cloning', async () => {
    const { loadSvgSource } = await import(srcBase + 'svg/load.ts')
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.append('a'.repeat(4096))
    const template = document.createElement('template')
    template.innerHTML = '<span>before</span>'
    svg.append(template)
    const xml = new XMLSerializer()
    const batch = async edit => {
      const before = xml.serializeToString(svg)
      const reads = Array.from({ length: 6 }, () => loadSvgSource(svg))
      edit()
      const after = await loadSvgSource(svg)
      return after === xml.serializeToString(svg) && (await Promise.all(reads)).every(s => s === before)
    }
    let attempts = 0
    Document.prototype.importNode = () => { attempts++; throw new Error('unavailable') }
    if (!await batch(() => { template.content.firstChild.textContent = 'after' }) || attempts) return false
    template.remove()
    return await batch(() => svg.setAttribute('fill', 'red')) && attempts === 1
  })
  await check('unused enamel edits preserve the lease until the controls affect an inset', async () => {
    const b = make({ quality: 128, mode: 'embossed' })
    await b.ready
    const edit = async (patch, reuse) => {
      const before = b.maps
      b.update(patch)
      while (b.pendingSize) await wait(1)
      if ((b.maps === before) !== reuse) throw new Error('Unexpected map reuse for ' + JSON.stringify(patch))
    }
    const relief = { enamelLevel: .42, enamelDome: .3, domeWidth: .2 }
    await edit({ relief }, true)
    await edit({ quality: 160, relief: { ...relief, enamelLevel: .48 } }, false)
    const svg = art.replace('<rect', '<rect data-relief="inset"')
    await edit({ svg }, false)
    await edit({ relief }, false)
    await edit({ relief: { ...relief, enamelDome: 0 } }, false)
    await edit({ relief: { ...relief, enamelDome: 0, domeWidth: .12 } }, true)
    await edit({ relief: { ...relief, domeWidth: .12 } }, false)
    const fresh = make({ svg, quality: 160, mode: 'embossed', relief: { ...relief, domeWidth: .12 } })
    await fresh.ready
    return b.maps.key === fresh.maps.key && b.toDataURL() === fresh.toDataURL()
  })
  await check('wire depth edits reuse installed maps and supersede an in-flight bake', async () => {
    const svg = await (await fetch('/logos/google.svg')).text()
    const b = make({ svg, quality: 320 })
    await b.ready
    const installed = b.maps
    const height = installed.value.heightScale
    const edit = async depth => {
      b.update({ relief: { depth } })
      while (b.pendingSize) await wait(1)
    }
    // Let the out-of-range request start acquiring textures before reversing it.
    const acquire = b.renderer.acquireBadgeTextures.bind(b.renderer)
    let started
    const pending = new Promise(resolve => { started = resolve })
    b.renderer.acquireBadgeTextures = (...args) => {
      b.renderer.acquireBadgeTextures = acquire
      const job = acquire(...args)
      started({ job })
      return job
    }
    b.update({ relief: { depth: height / 2 } })
    const { job } = await pending
    await edit(height)
    const stale = await job
    if (b.maps !== installed || stale.entry.refs !== 0) return false
    await edit(height * 2)
    if (b.maps !== installed) return false
    await edit(height / 2)
    return b.maps !== installed && b.maps.value.heightScale === height / 2
  })
  await check('enamel edits recheck page-dependent SVG visibility', async () => {
    for (const [paint, color] of [['var(--ink)', '#fff'], ['currentColor', 'unset'], ['currentColor', 'inherit']]) {
      document.body.style.setProperty('--ink', 'transparent')
      document.body.style.color = 'transparent'
      const svg = art.replace('currentColor', paint).replace('</svg>', '<circle r="3" fill="#fff"/></svg>')
      const b = make({ svg, color, mode: 'embossed', quality: 128 })
      await b.ready
      const before = b.toDataURL()
      document.body.style.setProperty('--ink', 'red')
      document.body.style.color = 'red'
      b.update({ relief: { enamelLevel: .37 } })
      while (b.pendingSize) await wait(1)
      if (before === b.toDataURL()) throw new Error('Stale paint for ' + paint + ' with color ' + color)
      b.destroy()
    }
    return true
  })
  await check('only small, fixed-paint artwork shares relief across colors', async () => {
    const { reliefMaps } = await import(srcBase + 'pipeline.ts')
    const { resolveOptions } = await import(srcBase + 'options.ts')
    const key = (svg, color, frame) => reliefMaps(svg, resolveOptions({ svg, color, frame }).bake, 128).key
    const fixed = art.replace('currentColor', '#123')
    const gradient = '<svg><defs><linearGradient id="a"><stop stop-color="#abc"/></linearGradient></defs><rect fill="url(#a)"/></svg>'
    for (const svg of [fixed, art.replace(' fill="currentColor"', ''), gradient]) {
      if (key(svg) !== key(svg, '#f00') || key(svg) === key(svg, 'inherit')) throw new Error(svg)
    }
    for (const svg of [
      art, art.replace('currentColor', 'CURRENTcolor'), art.replace('currentColor', 'current&#67;olor'),
      art.replace('fill', 'stroke'), gradient.replace('#abc', 'current&#x43;olor'),
      fixed.replace('#123', 'var(--ink)'), fixed.replace('fill="#123"', 'style="fill:var(--ink)"'),
      fixed.replace('<rect', '<style>rect{fill:var(--ink)}</style><rect'), art.replace('currentColor', 'current\\43 olor'),
      fixed.replace('width="20"', 'width="2em"'), '<svg><text>Label</text></svg>',
      fixed.replace('<rect', '<g>' + ' '.repeat(16_384) + '</g><rect'),
    ]) {
      if (key(svg, '#f00') === key(svg, '#00f')) throw new Error('Shared color key for ' + svg.slice(0, 160))
    }
    const frame = { path: 'var(--path)' }
    return key(fixed, '#f00', frame) !== key(fixed, '#00f', frame)
  })
  await check('shared maps retain the latest color when the SVG starts using it', async () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 20 10')
    svg.innerHTML = '<rect width="20" height="10" fill="#123"/>'
    const options = { svg, quality: 128, frame: { innerRing: .04 }, metal: { useSvgColor: true } }
    const a = make(options)
    const b = make({ ...options, color: '#f00' })
    await Promise.all([a.ready, b.ready])
    const installed = b.maps
    if (a.maps.value !== installed.value) return false
    b.update({ color: '#00f', relief: { enamelLevel: .42 } })
    while (b.pendingSize) await wait(1)
    if (b.maps !== installed) return false
    svg.querySelector('rect').setAttribute('fill', 'currentColor')
    b.update({ quality: 160 })
    while (b.pendingSize) await wait(1)
    const fresh = make({ ...options, quality: 160, color: '#00f', relief: { enamelLevel: .42 } })
    await fresh.ready
    if (b.toDataURL() !== fresh.toDataURL()) return false
    b.update({ color: '#0f0' })
    while (b.pendingSize) await wait(1)
    return b.toDataURL() !== fresh.toDataURL()
  })
  await check('single gradient retains enamel colours in auto mode', async () => {
    const { prepareSvg } = await import(srcBase + 'svg/prepare.ts')
    const svg = '<svg viewBox="0 0 10 10"><defs><linearGradient id="a"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs><rect width="10" height="10" fill="url(#a)"/></svg>'
    return prepareSvg(svg, { mode:'auto', color:'#fff', frame:null, outline:'auto', autoOutline:.012 }, 64).mode === 'cloisonne'
  })
  await check('crossing wires stay solid on raised fills and preserve actual cutouts', async () => {
    const { prepareSvg } = await import(srcBase + 'svg/prepare.ts')
    const { rasterizeSvg } = await import(srcBase + 'svg/rasterize.ts')
    const { maskChannel } = await import(srcBase + 'bake/masks.ts')
    const svg = `<svg viewBox="0 0 100 100">
      <rect width="100" height="100" data-relief="raised" data-material="base"/>
      <path d="M10 12L90 74Q60 95 12 48Z" stroke="red" stroke-width="3.7" fill="none" data-material="accent"/>
      <rect x="49" y="30" width="2" height="40" data-relief="inset" data-material="metal"/>
    </svg>`
    const size = 256
    const passes = prepareSvg(svg, { mode: 'auto', color: '#fff', frame: null, outline: 0 }, size)
    const bytes = await rasterizeSvg(passes.slotsB, size, '#000')
    const channel = maskChannel('slotsB', 'elevated')
    for (let y = 16; y < 240; y++) for (let x = 16; x < 240; x++) {
      const value = bytes[(y * size + x) * 4 + channel]
      if ((x < 124 || x > 131) && value !== 255) return false
      if (x === 128 && y > 86 && y < 170 && value !== 0) return false
    }
    return true
  })
  // Each pair must prepare to the same picture: the first is artwork as exported, the second its plain equivalent.
  await check('relief changes reuse the rasters and bake the same bytes, with and without workers', async () => {
    const { resolveOptions } = await import(srcBase + 'options.ts')
    const svg = '<svg viewBox="0 0 10 10"><rect width="9" height="9" fill="red" opacity=".5"/><circle cx="5" cy="5" r="3" fill="blue" stroke="gold"/></svg>'
    const createObjectURL = URL.createObjectURL
    let images = 0
    URL.createObjectURL = blob => { if (blob.type.startsWith('image/svg')) images++; return createObjectURL.call(URL, blob) }
    // Each query string is a separate module with its own caches.
    const bake = async (pipeline, relief) => (await import(`${srcBase}pipeline.ts?${pipeline}`)).reliefMaps(svg, resolveOptions({ svg, relief }).bake, 128).bake()
    const bytes = out => [out.surface, out.albedo, out.weights].map(a => new Uint8Array(a.buffer).join()).join() + out.heightScale + out.coverage
    const { Worker } = window
    for (const kind of ['pool', 'main']) {
      if (kind === 'main') window.Worker = undefined
      await bake(kind, {})
      const steps = [{ depth: .02 }, { profile: 'pillow' }, { floor: .6, bevel: .05 }]
      const before = images
      const reused = []
      for (const relief of steps) reused.push(bytes(await bake(kind, relief)))
      if (images !== before) return false
      for (const [i, relief] of steps.entries()) if (bytes(await bake(`${kind}-${i}`, relief)) !== reused[i]) return false
      if (images !== before + 4 * steps.length || new Set(reused).size !== steps.length) return false
    }
    window.Worker = Worker
    return true
  })
  await check('a relief edit rechecks inherited SVG custom properties', async () => {
    const { resolveOptions } = await import(srcBase + 'options.ts')
    const svg = '<svg viewBox="0 0 20 20"><rect style="opacity:var(--badge-alpha,1)" width="10" height="12"/><circle cx="17" cy="16" r="2"/></svg>'
    const coverage = async (depth, module) => {
      const { reliefMaps } = await import(`${srcBase}pipeline.ts?${module}`)
      const maps = await reliefMaps(svg, resolveOptions({ svg, relief: { depth } }).bake, 128).bake()
      return maps.coverage
    }
    const before = await coverage(.05, 'shared')
    document.body.style.setProperty('--badge-alpha', '0')
    const edited = await coverage(.06, 'shared')
    return edited !== before && edited === await coverage(.06, 'fresh')
  })
  await check('a relief edit rechecks inline CSS functions that read page styles', async () => {
    const { resolveOptions } = await import(srcBase + 'options.ts')
    const { reliefMaps } = await import(srcBase + 'pipeline.ts')
    const style = document.createElement('style')
    style.textContent = '@function --badge-ink() returns <color> { result: var(--ink); }'
    document.head.append(style)
    for (const fill of ['--badge-ink()', 'if(style(--hidden: 1): transparent; else: red)']) {
      if (!CSS.supports('fill', fill)) continue
      const svg = `<svg viewBox="0 0 20 20"><rect width="12" height="12" style="fill:${fill}"/></svg>`
      const bake = depth => reliefMaps(svg, resolveOptions({ svg, relief: { depth } }).bake, 128).bake()
      document.body.style.setProperty('--ink', 'red')
      document.body.style.setProperty('--hidden', '0')
      if ((await bake(.05)).coverage === 0) return false
      document.body.style.setProperty('--ink', 'transparent')
      document.body.style.setProperty('--hidden', '1')
      if ((await bake(.06)).coverage !== 0) return false
    }
    return true
  })
  await check('a relief edit rechecks configured colors inherited from the page', async () => {
    const { resolveOptions } = await import(srcBase + 'options.ts')
    const svg = '<svg viewBox="0 0 20 20"><rect width="12" height="12" fill="currentColor"/></svg>'
    const { reliefMaps } = await import(srcBase + 'pipeline.ts')
    for (const color of ['inherit', 'currentColor', '  UnSeT  ', 'revert', 'revert-layer']) {
      const bake = depth => reliefMaps(svg, resolveOptions({ svg, color, relief: { depth } }).bake, 128).bake()
      document.body.style.color = 'red'
      if ((await bake(.05)).coverage === 0) return false
      document.body.style.color = 'transparent'
      if ((await bake(.06)).coverage !== 0) return false
    }
    return true
  })
  await check('SVG structure and units match their plain equivalents', async () => {
    const { prepareSvg } = await import(srcBase + 'svg/prepare.ts')
    const size = 96
    const pixels = async svg => {
      const image = new Image()
      image.src = 'data:image/svg+xml,' + encodeURIComponent(svg)
      await image.decode()
      const ctx = new OffscreenCanvas(size, size).getContext('2d')
      ctx.drawImage(image, 0, 0, size, size)
      return ctx.getImageData(0, 0, size, size).data
    }
    const frame = { path: 'M0 0H100V100H0Z', material: 'metal', innerRing: .02, padding: .1 }
    const outline = 'fill="none" stroke="#fff" stroke-width="2"'
    const pairs = {
      'symbol presentation': [
        `<svg viewBox="0 0 24 24"><symbol id="i" viewBox="0 0 24 24" ${outline}><circle cx="12" cy="12" r="8"/></symbol><use href="#i"/></svg>`,
        `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" ${outline}/></svg>`,
      ],
      'symbol reused before its definition': [
        '<svg viewBox="0 0 40 20"><use href="#s" width="10" height="10"/><use href="#s" x="20" width="20" height="20"/><symbol id="s" viewBox="0 0 10 10"><rect width="10" height="10" fill="#e33"/></symbol></svg>',
        '<svg viewBox="0 0 40 20"><rect width="10" height="10" fill="#e33"/><rect x="20" width="20" height="20" fill="#e33"/></svg>',
      ],
      'id styles on a used shape': [
        '<svg viewBox="0 0 20 20"><style>#s{fill:#e33}</style><defs><rect id="s" width="20" height="10"/></defs><use href="#s"/><rect y="10" width="20" height="10" fill="#36c"/></svg>',
        '<svg viewBox="0 0 20 20"><rect width="20" height="10" fill="#e33"/><rect y="10" width="20" height="10" fill="#36c"/></svg>',
      ],
      'percentages in a wide viewBox': [
        '<svg viewBox="0 0 200 100"><rect width="100%" height="100%" fill="#36c"/><circle cx="50%" cy="50%" r="30" fill="#e33"/></svg>',
        '<svg viewBox="0 0 200 100"><rect width="200" height="100" fill="#36c"/><circle cx="100" cy="50" r="30" fill="#e33"/></svg>',
      ],
      'page-sized root styles': [
        '<svg viewBox="0 0 20 20" style="width:1em;height:1em;overflow:hidden"><rect width="20" height="20" fill="#e33"/></svg>',
        '<svg viewBox="0 0 20 20"><rect width="20" height="20" fill="#e33"/></svg>',
      ],
      'custom properties on :root': [
        '<svg viewBox="0 0 20 20"><style>:root{--a:#e33;--b:#3c6}</style><rect width="10" height="20" fill="var(--a)"/><rect x="10" width="10" height="20" fill="var(--b)"/></svg>',
        '<svg viewBox="0 0 20 20"><rect width="10" height="20" fill="#e33"/><rect x="10" width="10" height="20" fill="#3c6"/></svg>',
      ],
      'root rules in the artwork stylesheet': [
        '<svg class="logo" viewBox="0 0 20 20"><style>svg{display:none;width:1em;opacity:.5}svg.logo{display:block;opacity:1}</style><rect width="20" height="20" fill="#e33"/></svg>',
        '<svg viewBox="0 0 20 20"><rect width="20" height="20" fill="#e33"/></svg>',
      ],
      'nested SVG rules in the artwork stylesheet': [
        '<svg viewBox="0 0 20 20"><style>svg > svg, svg svg{display:none;fill:#36c}</style><rect width="20" height="20"/></svg>',
        '<svg viewBox="0 0 20 20"><rect width="20" height="20" fill="#000"/></svg>',
      ],
      'currentColor set on the root': [
        '<svg viewBox="0 0 20 20" fill="currentColor"><rect width="10" height="20" color="#e33"/><rect x="10" width="10" height="20" color="#36c"/></svg>',
        '<svg viewBox="0 0 20 20"><rect width="10" height="20" fill="#e33"/><rect x="10" width="10" height="20" fill="#36c"/></svg>',
      ],
      'an id that looks like :root': [
        '<svg viewBox="0 0 20 20"><style>:root{--b:#36c}rect{fill:url(#:root)}</style><linearGradient id=":root"><stop stop-color="#e33"/><stop offset="1" stop-color="var(--b)"/></linearGradient><rect width="20" height="20"/></svg>',
        '<svg viewBox="0 0 20 20"><linearGradient id="g"><stop stop-color="#e33"/><stop offset="1" stop-color="#36c"/></linearGradient><rect width="20" height="20" fill="url(#g)"/></svg>',
      ],
      'path rules in the artwork stylesheet': [
        '<svg viewBox="0 0 20 20"><style>path{fill:none;stroke:#e33;stroke-width:2;opacity:.9}</style><path d="M4 4H16V16H4Z"/></svg>',
        '<svg viewBox="0 0 20 20"><path d="M4 4H16V16H4Z" fill="none" stroke="#e33" stroke-width="2" opacity=".9"/></svg>',
      ],
      'physical units without a viewBox': [
        '<svg width="25.4mm" height="1in"><rect width="96" height="96" fill="#36c"/><circle cx="48" cy="48" r="30" fill="#e33"/></svg>',
        '<svg viewBox="0 0 96 96"><rect width="96" height="96" fill="#36c"/><circle cx="48" cy="48" r="30" fill="#e33"/></svg>',
      ],
      'Inkscape attributes on the root': [
        '<svg xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" viewBox="0 0 20 20" inkscape:version="1.4" sodipodi:docname="logo.svg"><rect width="20" height="20" fill="#e33"/></svg>',
        '<svg viewBox="0 0 20 20"><rect width="20" height="20" fill="#e33"/></svg>',
      ],
      'a namespace prefix on every element': [
        '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><svg:rect width="20" height="20" fill="#36c"/><svg:circle cx="10" cy="10" r="6" fill="#e33"/></svg:svg>',
        '<svg viewBox="0 0 20 20"><rect width="20" height="20" fill="#36c"/><circle cx="10" cy="10" r="6" fill="#e33"/></svg>',
      ],
      'a prefixed attribute on <use>': [
        '<svg xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" viewBox="0 0 20 20"><defs><rect id="s" width="10" height="20" fill="#e33"/></defs><use href="#s" x="10" inkscape:label="Bar"/></svg>',
        '<svg viewBox="0 0 20 20"><rect x="10" width="10" height="20" fill="#e33"/></svg>',
      ],
      'a prefixed attribute on <symbol>': [
        '<svg xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" viewBox="0 0 20 20"><symbol id="s" viewBox="0 0 20 20" inkscape:label="Bar"><rect x="10" width="10" height="20" fill="#e33"/></symbol><use href="#s"/></svg>',
        '<svg viewBox="0 0 20 20"><rect x="10" width="10" height="20" fill="#e33"/></svg>',
      ],
      'a percentage x on <use>': [
        '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#36c"/><defs><rect id="s" width="25" height="40" fill="#e33"/></defs><use href="#s" x="50%"/></svg>',
        '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#36c"/><rect x="50" width="25" height="40" fill="#e33"/></svg>',
      ],
      'a percentage y on <use> in a wide, offset viewBox': [
        '<svg viewBox="-50 20 200 100"><rect x="-50" y="20" width="200" height="100" fill="#36c"/><defs><rect id="s" width="25" height="40" fill="#e33"/></defs><use href="#s" y="50%"/></svg>',
        '<svg viewBox="-50 20 200 100"><rect x="-50" y="20" width="200" height="100" fill="#36c"/><rect y="50" width="25" height="40" fill="#e33"/></svg>',
      ],
      'pixel offsets on <use>': [
        '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#36c"/><defs><rect id="s" width="25" height="40" fill="#e33"/></defs><use href="#s" x="50px" y="30px"/></svg>',
        '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#36c"/><rect x="50" y="30" width="25" height="40" fill="#e33"/></svg>',
      ],
      'numeric offsets on <use>': [
        '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#36c"/><defs><rect id="s" width="25" height="40" fill="#e33"/></defs><use href="#s" x="50" y="30"/></svg>',
        '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#36c"/><rect x="50" y="30" width="25" height="40" fill="#e33"/></svg>',
      ],
      'a percentage offset after the transform on <use>': [
        '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#36c"/><defs><rect id="s" width="25" height="40" fill="#e33"/></defs><use href="#s" x="50%" transform="translate(0 20) scale(.8)"/></svg>',
        '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#36c"/><rect x="50" transform="translate(0 20) scale(.8)" width="25" height="40" fill="#e33"/></svg>',
      ],
      'a percentage offset on <use> inside a symbol': [
        '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#36c"/><defs><rect id="s" width="25" height="40" fill="#e33"/></defs><symbol id="i" viewBox="0 0 200 200"><use href="#s" x="50%" y="25%"/></symbol><use href="#i"/></svg>',
        '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#36c"/><rect x="50" y="25" width="12.5" height="20" fill="#e33"/></svg>',
      ],
      'a percentage offset on <use> without a viewBox': [
        '<svg width="200" height="100"><rect width="200" height="100" fill="#36c"/><defs><rect id="s" width="25" height="40" fill="#e33"/></defs><use href="#s" x="50%" y="50%"/></svg>',
        '<svg viewBox="0 0 200 100"><rect width="200" height="100" fill="#36c"/><rect x="100" y="50" width="25" height="40" fill="#e33"/></svg>',
      ],
      'a percentage offset on <use> inside another <use>': [
        '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#36c"/><defs><rect id="s" width="25" height="40" fill="#e33"/></defs><use href="#s"><use href="#s" x="50%"/></use></svg>',
        '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#36c"/><rect width="25" height="40" fill="#e33"/></svg>',
      ],
      'xml:space on the root': [
        '<svg viewBox="0 0 40 20" xml:space="preserve"><text y="16" font-size="16" fill="#e33">H    H</text></svg>',
        // Chrome only applies xml:space on the text itself, so the equivalent keeps it on an ancestor.
        '<svg viewBox="0 0 40 20"><g xml:space="preserve"><text y="16" font-size="16" fill="#e33">H    H</text></g></svg>',
      ],
    }
    for (const [name, sources] of Object.entries(pairs)) for (const framed of [null, frame]) {
      const [actual, expected] = sources.map(svg => prepareSvg(svg, { mode:'auto', color:'#fff', frame: framed, outline:'auto', autoOutline:.012 }, size))
      if (actual.mode !== expected.mode) throw new Error(`${name}: ${actual.mode} instead of ${expected.mode}`)
      for (const pass of ['roles', 'slotsA', 'slotsB', 'albedo']) {
        const [a, b] = await Promise.all([pixels(actual[pass]), pixels(expected[pass])])
        let different = 0
        for (let i = 0; i < a.length; i += 4) if ([0, 1, 2, 3].some(c => Math.abs(a[i + c] - b[i + c]) > 48)) different++
        if (different > size * size * .005) throw new Error(`${name}${framed ? ' (framed)' : ''}: ${different} ${pass} pixels differ`)
      }
    }
    return true
  })
  await check('page styles do not leak into SVG preparation', async () => {
    const { prepareSvg } = await import(srcBase + 'svg/prepare.ts')
    const svg = '<svg viewBox="0 0 20 20"><rect width="10" height="20"/><rect x="10" width="10" height="20" fill="#e33"/></svg>'
    const frame = { path: 'M0 0H100V100H0Z', material: 'metal', innerRing: .02, padding: .1 }
    const pageStyle = document.head.appendChild(document.createElement('style'))
    for (const framed of [null, frame]) {
      const prepare = css => {
        pageStyle.textContent = css
        return JSON.stringify(prepareSvg(svg, { mode:'auto', color:'#fff', frame: framed, outline:'auto', autoOutline:.012 }, 64))
      }
      const expected = prepare('')
      for (const css of ['body{visibility:hidden}', 'body > *{visibility:hidden !important}', 'body{fill:#36c;stroke:#3c6}']) {
        if (prepare(css) !== expected) throw new Error(`${css} changed the artwork${framed ? ' (framed)' : ''}`)
      }
    }
    return true
  })
  await check('a badge created under a hidden body shows its artwork once revealed', async () => {
    const svg = '<svg viewBox="0 0 20 20"><rect width="20" height="20" fill="#e33"/></svg>'
    document.body.style.visibility = 'hidden'
    const badges = [null, 'circle'].map(frame => make({ svg, frame, mode: 'cloisonne' }))
    await Promise.all(badges.map(b => b.ready))
    document.body.style.visibility = ''
    await wait(100)
    // Red enamel in the middle: a blank badge is transparent there, and a bare plate is black.
    return badges.every(({ canvas }) => {
      const [r, g, b, a] = canvas.getContext('2d').getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data
      return a > 200 && r > g + 40 && r > b + 40
    })
  })
  await check('a badge only captures touch gestures when it can be dragged', async () => {
    const touch = interaction => make({ interaction }).canvas.style.touchAction
    return touch('tilt') === 'auto' && touch('none') === 'auto' && touch('drag') === 'none'
  })
  // Both the WebGL picture and the flat fallback reach the page through the badge's own drawImage.
  // Waiting for frames instead of time keeps a stalled page from looking like one that skipped its draws.
  const lockedPointer = async () => {
    const b = make({ locked: true }); await b.ready; b.host.scrollIntoView()
    for (let i = 0; i < 3; i++) await nextFrame()
    const before = b.toDataURL()
    const { ctx } = b, drawImage = ctx.drawImage.bind(ctx)
    let draws = 0
    ctx.drawImage = (...args) => { draws++; drawImage(...args) }
    const point = async (type, x) => { b.canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 5, pointerType: 'mouse' })); await nextFrame() }
    for (let x = 0; x < 5; x++) await point('pointermove', x)
    await point('pointerleave', 0)
    if (draws) throw new Error(`${draws} draws`)
    return b.toDataURL() === before
  }
  await check('locked badges do not redraw for the pointer', lockedPointer)
  await check('locked fallback does not redraw for the pointer', lockedPointer, true)
  await check('locked badges skip shading and pose redraws and apply edits on unlock', async () => {
    const b = make({ locked: true })
    await b.ready
    if (!b.renderer) throw new Error('WebGL required')
    b.host.scrollIntoView()
    for (let i = 0; i < 3; i++) await nextFrame()
    const image = () => b.canvas.toDataURL()
    const initial = image(), start = b.time
    const draw = b.ctx.drawImage.bind(b.ctx)
    let draws = 0
    b.ctx.drawImage = (...args) => { draws++; draw(...args) }
    const edits = { metal: 'copper', exposure: 1.7, pose: { yaw: 45 } }
    b.update(edits)
    await nextFrame()
    if (draws || image() !== initial || b.time === start) throw new Error('expected a tick without a draw')
    b.update({ lockedColor: '#ff0000' })
    await nextFrame()
    const red = image()
    if (draws !== 1 || red === initial) return false
    b.update({ padding: 0.2 })
    await nextFrame()
    if (draws !== 2 || image() === red) return false
    b.update({ interaction: 'drag' })
    if (b.canvas.style.cursor === 'grab') return false
    b.update({ locked: false })
    await nextFrame()
    const expected = make({ ...edits, padding: 0.2 })
    await expected.ready
    return b.canvas.style.cursor === 'grab' && image() === expected.canvas.toDataURL()
  })
  const scrollReentry = async () => {
    document.body.style.height = '4000px'
    const b = make({ interaction: 'none', pose: { yaw: 15 } })
    b.canvas.style.pointerEvents = 'none'
    await b.ready
    const scroll = async visible => {
      scrollTo(0, visible ? 0 : 2000)
      while (b.visible !== visible) await nextFrame()
      await nextFrame() // Let the scheduled frame run after intersection delivery.
    }
    await scroll(false)
    const { ctx, canvas } = b
    const draw = ctx.drawImage.bind(ctx)
    let draws = 0
    ctx.drawImage = (...args) => { draws++; draw(...args) }
    const painted = () => ctx.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[3] > 0
    await scroll(true)
    if (draws || !painted()) throw new Error('clean re-entry should reuse the first paint')

    await scroll(false)
    b.update({ padding: 0.25 })
    await nextFrame()
    if (!draws || !painted()) throw new Error('missed offscreen update')
    const width = canvas.width
    b.host.style.width = '120px'
    while (canvas.width === width) await nextFrame()
    if (!painted()) throw new Error('blank after resize')
    draws = 0
    await scroll(true)
    if (draws) throw new Error('repainted a completed resize')

    await scroll(false)
    canvas.width = canvas.width
    if (painted()) throw new Error('expected canvas reset')
    await scroll(true)
    if (!painted()) throw new Error('missed canvas reset')
    await scroll(false)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    canvas.dispatchEvent(new Event('contextrestored'))
    await nextFrame()
    if (!painted()) throw new Error('missed offscreen 2D context restoration')
    await scroll(true)

    if (b.renderer) {
      await scroll(false)
      b.renderFrame({ yaw: 80 })
      const sample = canvas.toDataURL()
      await scroll(true)
      if (canvas.toDataURL() === sample || !painted()) throw new Error('absolute sample persisted')
      await scroll(false)
      b.update({ idle: 'float' })
      await nextFrame()
      await scroll(true)
      const yaw = b.yaw.x
      await nextFrame()
      if (b.yaw.x === yaw) throw new Error('motion did not resume')
    }
    return true
  }
  await check('scrolling reuses only current badge pixels and resumes motion', scrollReentry)
  await check('scrolling reuses only current fallback pixels', scrollReentry, true)
  await check('unlocking lets the pointer tilt again and locking returns the badge to flat', async () => {
    const b = make({ locked: true }); await b.ready; b.host.scrollIntoView()
    const { left, top } = b.canvas.getBoundingClientRect()
    const move = async () => { b.canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: left + 90, clientY: top + 10, pointerType: 'mouse' })); await nextFrame() }
    const rest = () => { for (let i = 0; i < 200; i++) b.frame(1/60) }
    await move(); b.update({ locked: false }); await nextFrame()
    if (b.yaw.x !== 0 || b.pitch.x !== 0) return false
    await move()
    if (b.yaw.x === 0 || b.pitch.x === 0) return false
    rest()
    if (b.yaw.x < 5 || b.pitch.x > -5) return false
    b.update({ locked: true }); rest()
    return b.yaw.x === 0 && b.pitch.x === 0
  })
  await check('fallback accepts namespace-free SVG', async () => { const b = make(); return await settle(b.ready) === 'ready' }, true)
  await check('fallback only reuses static inline artwork across relief edits', async () => {
    const b = make({ color: 'red' })
    await b.ready
    const update = async options => {
      b.update(options)
      while (b.pendingSize) await nextFrame()
    }
    const decode = HTMLImageElement.prototype.decode
    let decodes = 0
    HTMLImageElement.prototype.decode = function () { decodes++; return decode.call(this) }
    const pixel = () => b.canvas.getContext('2d').getImageData(50, 50, 1, 1).data
    await update({ relief: { depth: 0.08 } })
    if (decodes !== 0 || pixel()[0] !== 255) return false
    const element = new DOMParser().parseFromString(art.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '), 'image/svg+xml').documentElement
    for (const svg of [
      art.replace('<rect', '<style>@media screen { rect { fill: red } }</style><rect'),
      art.replace('<rect', '<rect style="fill: red"'),
      art.replace('<rect', '<image href="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="/><rect'),
      element,
    ]) {
      await update({ svg, relief: {} })
      if (svg === element) element.querySelector('rect').setAttribute('fill', 'blue')
      decodes = 0
      await update({ relief: { depth: 0.08 } })
      if (decodes !== 1) return false
    }
    return pixel()[2] === 255
  }, true)
  await check('fallback uses currentColor and updates it', async () => {
    const b = make({ svg: art.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '), color:'#ff0000' }); await b.ready
    const pixel = () => [...b.canvas.getContext('2d').getImageData(50,50,1,1).data]
    const first = pixel(); b.update({color:'#0000ff'}); await wait(150); const second = pixel()
    return first[0] > 200 && second[2] > 200
  }, true)
  await check('fallback preserves non-square SVG aspect ratio', async () => {
    const b = make({ svg: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="red"/></svg>' }); await b.ready
    return b.canvas.getContext('2d').getImageData(50,15,1,1).data[3] === 0
  }, true)
  await check('fallback exports draw option changes before the next frame', async () => {
    const b = make({svg: art}); await b.ready
    b.update({padding:.3})
    b.toDataURL()
    const ctx = b.canvas.getContext('2d')
    return ctx.getImageData(10,50,1,1).data[3] === 0 && ctx.getImageData(50,50,1,1).data[3] > 0
  }, true)
  await check('fallback readiness waits for a visible canvas', async () => {
    const host = document.createElement('div')
    host.style.cssText = 'display:none;width:100px;height:100px'
    document.body.append(host)
    const b = new Badge(host, {svg:art, onError(){}})
    b.update({quality:64})
    let ready = false
    b.ready.then(() => {ready = true})
    await wait(100)
    const pending = !ready && b.canvas.width === 0
    host.style.display = 'block'
    return pending && await settle(b.ready) === 'ready'
  }, true)
  await check('toBlob encoding errors reject asynchronously', async () => {
    const b = make(); await b.ready
    b.canvas.toBlob = () => {throw new DOMException('Tainted canvas', 'SecurityError')}
    try {
      const promise = b.toBlob()
      return await promise.then(() => false, error => error.name === 'SecurityError')
    } catch {return false}
  })
  await check('stale fallback decoding cannot overwrite newer artwork', async () => {
    const b = make({svg: art}); await b.ready
    const decode = HTMLImageElement.prototype.decode
    let calls = 0
    HTMLImageElement.prototype.decode = async function() { await decode.call(this); if (++calls === 1) await wait(200) }
    b.update({color:'#ff0000'}); await wait(30); b.update({color:'#0000ff'}); await wait(350)
    b.host.style.width = b.host.style.height = '101px'; await wait(100)
    const p = b.canvas.getContext('2d').getImageData(50,50,1,1).data
    return p[2] > 200 && p[0] < 10
  }, true)
  await check('only adjacent identical scheduled draws share a WebGL pass', async () => {
    const { schedule } = await import(srcBase + 'scheduler.ts')
    const badges = Array.from({ length: 5 }, () => make({ interaction: 'none' }))
    // Match test.html so shrinking the shared surface can't split the first run.
    for (const b of badges) b.host.style.width = b.host.style.height = '150px'
    await Promise.all(badges.map(b => b.ready))
    await nextFrame()
    const gl = badges[0].renderer.gl
    const clear = gl.clear.bind(gl)
    let passes = 0
    gl.clear = mask => { passes++; clear(mask) }
    // Chrome can change 2D downsampling after getImageData. Give independent
    // draws matching readback histories, including the first read on each canvas.
    const controls = badges.map(b => b.canvas.cloneNode().getContext('2d'))
    const read = ctx => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data
    const split = 2
    let tick = 0
    const checkFrame = async (expected, change, interrupt) => {
      const before = gl.canvas.width
      tick++
      passes = 0
      for (const b of badges) {
        // A skipped copy must fail even when the previous frame looked identical.
        b.ctx.clearRect(0, 0, b.canvas.width, b.canvas.height)
        b.invalidate()
        if (b === badges[split - 1] && interrupt) schedule({ frame() { interrupt(b); return false } })
      }
      change?.(badges[2])
      await new Promise(requestAnimationFrame)
      if (passes !== expected) throw new Error(`expected ${expected} passes, got ${passes}`)
      const after = gl.canvas.width
      for (const [index, b] of badges.entries()) {
        // Reproduce the same backing size on both sides of a mid-tick resize.
        const width = index < split ? before : after
        if (gl.canvas.width !== width) gl.canvas.width = width
        const target = b.ctx
        const scheduled = read(target)
        // Independently draw the exact current motion state, including shine.
        const control = controls[index]
        control.clearRect(0, 0, b.canvas.width, b.canvas.height)
        b.ctx = control
        try { b.renderNow() } finally { b.ctx = target }
        const direct = read(control)
        if (!direct.some(x => x)) throw new Error(`blank direct draw at tick ${tick}, badge ${index}`)
        if (scheduled.length !== direct.length) throw new Error('canvas size mismatch')
        const byte = scheduled.findIndex((x, i) => x !== direct[i])
        if (byte !== -1) throw new Error(`RGBA mismatch at tick ${tick}, badge ${index}, byte ${byte}: ${scheduled[byte]} vs ${direct[byte]}`)
      }
      if (passes !== expected + badges.length) throw new Error('direct draw reused a pass')
    }
    await checkFrame(1)
    await checkFrame(1)
    await checkFrame(3, b => b.update({ metal: 'copper' }))
    await checkFrame(1, b => b.update({ metal: 'gold' }))
    // Even a direct draw of the same pose must break the scheduled sequence.
    await checkFrame(3, null, b => b.renderFrame(b.resolved.render.pose))
    await checkFrame(3, null, b => b.toDataURL())
    await checkFrame(2, null, b => { b.renderer.canvas.width += 128 })
    // An unavailable drawing buffer must disable sharing until it recovers.
    Object.defineProperty(gl, 'drawingBufferWidth', { configurable: true, value: 0 })
    await checkFrame(badges.length)
    delete gl.drawingBufferWidth
    await checkFrame(1)
    await checkFrame(3, b => b.glint())
    return gl.getError() === gl.NO_ERROR
  })
  await check('context restore rebuilds textures', async () => {
    const b = make(); await b.ready
    const renderer = b.renderer
    const ext = renderer.gl.getExtension('WEBGL_lose_context')
    const restored = new Promise(resolve => renderer.canvas.addEventListener('webglcontextrestored', resolve, {once:true}))
    ext.loseContext(); await wait(100); ext.restoreContext(); await restored
    // Restoring the WebGL context starts an asynchronous bake and environment
    // upload. Wait for their actual completion, including on slower CI GPUs.
    const deadline = performance.now() + 5000
    while ((!b.maps || !b.env || b.maps.value.generation !== renderer.generation) && performance.now() < deadline) await wait(25)
    b.toDataURL()
    return !!b.maps && !!b.env && b.maps.value.generation === renderer.generation && renderer.gl.getError() === renderer.gl.NO_ERROR
  })
  await check('small badges release the large canvas without losing image quality', async () => {
    const options = { interaction: 'none', pose: { pitch: -12, yaw: 25 } }
    const small = make(options); await small.ready
    const canvas = small.renderer.canvas
    // Read through a separate canvas so repeated readbacks don't switch the
    // badge's own 2D drawing backend halfway through the comparison.
    const snapshot = document.createElement('canvas')
    snapshot.width = small.canvas.width
    snapshot.height = small.canvas.height
    const ctx = snapshot.getContext('2d', { willReadFrequently: true })
    const redraw = () => {
      small.renderNow()
      ctx.globalCompositeOperation = 'copy'
      ctx.drawImage(small.canvas, 0, 0)
      return ctx.getImageData(0, 0, snapshot.width, snapshot.height).data
    }
    const before = redraw()
    const { pixelError, pixelRegression } = await import(srcBase + '../scripts/lib/pixel-error.mjs')
    const differences = []
    const start = canvas.width
    const large = make({ ...options, quality: 64 })
    large.host.style.width = large.host.style.height = '520px'; await large.ready
    const deadline = performance.now() + 5000
    while (large.canvas.width < 520 && performance.now() < deadline) await wait(25)
    large.renderNow()
    const grown = canvas.width
    if (!large.ctx.getImageData(0, 0, large.canvas.width, large.canvas.height).data.some(value => value > 0)) return 'large badge is blank'
    large.destroy()
    for (let i = 0; i < 10; i++) differences.push(pixelError(redraw(), before))
    const shrunk = canvas.width
    const ext = small.renderer.gl.getExtension('WEBGL_lose_context')
    const restored = new Promise(resolve => canvas.addEventListener('webglcontextrestored', resolve, {once:true}))
    ext.loseContext(); await wait(100); ext.restoreContext(); await restored
    while ((!small.maps || !small.env) && performance.now() < deadline + 5000) await wait(25)
    if (!small.maps || !small.env) return 'context did not recover'
    differences.push(pixelError(redraw(), before))
    const mismatch = differences.find(pixelRegression)
    return (before.some(value => value > 0) && start < 1024 && grown >= 1040 && shrunk <= start && !mismatch) ||
      JSON.stringify({ start, grown, shrunk, mismatch })
  })
  await check('image changes invalidate immediately and equivalent images keep the current load', async () => {
    const url = '/env/studio.hdr'
    const b = make({ environment: url })
    await b.ready
    const token = b.envToken
    b.update({ environment: { url, intensity: 1 } })
    if (b.dirty || b.envToken !== token) return false
    b.update({ environment: { url, intensity: 2 } })
    if (!b.dirty || b.envToken !== token + 1) return false
    b.toDataURL()
    b.update({ environment: { url: url + '?other', intensity: 2 } })
    return b.dirty && b.envToken === token + 2
  })
  await check('context restore during environment download', async () => {
    const fetchOriginal = window.fetch
    window.fetch = async (...args) => {
      if (String(args[0]).includes('slow.hdr')) { await wait(400); return fetchOriginal('/env/studio.hdr') }
      return fetchOriginal(...args)
    }
    const b = make({ environment: {url:'/slow.hdr'} })
    const renderer = b.renderer
    const ext = renderer.gl.getExtension('WEBGL_lose_context')
    const restored = new Promise(resolve => renderer.canvas.addEventListener('webglcontextrestored', resolve, {once:true}))
    ext.loseContext(); await wait(100); ext.restoreContext(); await restored
    const ready = await settle(b.ready); await wait(300)
    b.toDataURL()
    return ready === 'ready' && renderer.gl.getError() === renderer.gl.NO_ERROR
  })
  await check('modern CSS material colours convert to sRGB', async () => {
    const {parseColor} = await import(srcBase + 'color.ts')
    const [r,g,b] = parseColor('color(srgb 1 0 0)')
    return r > .99 && g < .01 && b < .01
  })
  await check('calculated RGB material channels match numeric channels', async () => {
    const {parseColor} = await import(srcBase + 'color.ts')
    const expected = parseColor('rgb(200 0 0)')
    return parseColor('rgb(calc(255 - 55) 0 0)').every((channel, i) => channel === expected[i])
  })
  await check('oversized environment fails cleanly before GPU upload', async () => {
    const errors = []
    const b = make({onError(error) { errors.push(error.message) }})
    await b.ready
    const gl = b.renderer.gl
    const get = gl.getParameter.bind(gl)
    gl.getParameter = parameter => parameter === gl.MAX_TEXTURE_SIZE ? 8 : get(parameter)
    b.update({environment:{url:'/env/studio.hdr?texture-limit-check'}})
    await wait(500)
    gl.getParameter = get
    return errors.length === 1 && errors[0].includes('GPU texture limit') && gl.getError() === gl.NO_ERROR
  })
  await check('SVG load errors always reject asynchronously', async () => {
    const {loadSvgSource} = await import(srcBase + 'svg/load.ts')
    try { const promise = loadSvgSource('data:image/svg+xml,%broken'); return await settle(promise) === 'rejected' }
    catch { return false }
  })
  await check('percent-encoded base64 SVG data URLs preserve Unicode', async () => {
    const { loadSvgSource } = await import(srcBase + 'svg/load.ts')
    const svg = '<svg><title>奖</title></svg>'
    const body = btoa(String.fromCharCode(...new TextEncoder().encode(svg)))
    const encoded = '%' + body.charCodeAt(0).toString(16) + body.slice(1)
    return await loadSvgSource('data:image/svg+xml;base64,' + encoded) === svg &&
      await loadSvgSource('data:image/svg+xml;BASE64,' + body) === svg
  })
  await check('detached unsized hosts initialize when attached', async () => {
    const host = document.createElement('div')
    const b = new Badge(host, {svg:art}); document.body.append(host)
    return await settle(b.ready) === 'ready' && host.getAttribute('role') === 'img'
  })
  await check('canvas and PNG keep physical dimensions across writing modes', async () => {
    const host = document.createElement('div')
    host.style.cssText = 'writing-mode:vertical-rl;width:240px;height:120px'
    document.body.append(host)
    const b = new Badge(host, { svg: art })
    const checkSize = async (width, height) => {
      // A busy browser can deliver the resize a few frames late.
      for (let i = 0; i < 10 && b.canvas.width !== width; i++) await nextFrame()
      const png = await createImageBitmap(await b.toBlob())
      const { width: pngWidth, height: pngHeight } = png
      png.close()
      if (b.canvas.width !== width || b.canvas.height !== height || pngWidth !== width || pngHeight !== height) {
        throw new Error(`expected ${width}×${height}, got canvas ${b.canvas.width}×${b.canvas.height} and PNG ${pngWidth}×${pngHeight}`)
      }
    }
    await b.ready
    await checkSize(240, 120)
    // Swapping the physical dimensions preserves both logical sizes, so
    // ResizeObserver may deliver nothing for this writing-mode change.
    host.style.cssText = 'writing-mode:horizontal-tb;width:120px;height:240px'
    await nextFrame()
    await checkSize(120, 240)
    host.style.cssText = 'writing-mode:vertical-rl;width:240px;height:120px'
    await nextFrame()
    await checkSize(240, 120)
    host.style.writingMode = 'horizontal-tb'
    host.style.width = '180px'
    await nextFrame()
    await checkSize(180, 120)

    // A caller can also set a vertical mode directly on the canvas.
    b.canvas.style.writingMode = 'vertical-rl'
    host.style.width = '240px'
    await nextFrame()
    await checkSize(240, 120)
    b.canvas.style.writingMode = 'horizontal-tb'
    host.style.width = '120px'
    host.style.height = '240px'
    await nextFrame()
    await checkSize(120, 240)

    // The canvas attributes stay unchanged throughout each axis swap.
    b.canvas.style.writingMode = 'inherit'
    host.style.cssText = 'writing-mode:vertical-rl;width:240px;height:120px'
    await nextFrame()
    await checkSize(240, 120)
    host.style.cssText = 'writing-mode:horizontal-tb;width:120px;height:240px'
    await nextFrame()
    await checkSize(120, 240)

    const style = document.createElement('style')
    host.className = 'badge'
    style.textContent = `
      .vertical .badge { width: 240px !important; height: 120px !important }
      .vertical canvas { writing-mode: vertical-rl !important }
    `
    document.head.append(style)
    document.body.classList.add('vertical')
    await nextFrame()
    await checkSize(240, 120)
    document.body.classList.remove('vertical')
    await nextFrame()
    await checkSize(120, 240)

    // A data attribute alone can flip the axes without changing logical sizes.
    style.textContent = '[data-vertical] { writing-mode: vertical-rl }'
    host.style.cssText = 'inline-size:120px;block-size:240px'
    host.setAttribute('data-vertical', '')
    await nextFrame()
    await checkSize(240, 120)
    host.removeAttribute('data-vertical')
    await nextFrame()
    await checkSize(120, 240)
    return true
  })
  await check('a media query can swap the physical axes of a mounted badge', async () => {
    // No attribute on the badge or its ancestors changes, and the host keeps
    // both logical sizes throughout.
    const style = document.createElement('style')
    style.textContent = '.badge { writing-mode: vertical-rl }'
    style.media = 'all'
    document.head.append(style)
    const host = document.createElement('div')
    host.className = 'badge'
    host.style.cssText = 'inline-size:120px;block-size:240px'
    document.body.append(host)
    const b = new Badge(host, { svg: art })
    await b.ready
    const sizes = []
    const record = async width => {
      for (let i = 0; i < 10 && b.canvas.width !== width; i++) await nextFrame()
      const png = await createImageBitmap(await b.toBlob())
      sizes.push(`${b.canvas.width}x${b.canvas.height}/${png.width}x${png.height}`)
      png.close()
    }
    await record(240)
    for (const [media, width] of [['(max-width: 1px)', 120], ['all', 240]]) {
      style.media = media
      await nextFrame()
      await record(width)
    }
    const expected = '240x120/240x120 120x240/120x240 240x120/240x120'
    if (sizes.join(' ') !== expected) throw new Error(`expected ${expected}, got ${sizes.join(' ')}`)
    return true
  })
  await check('an axis swap right after mounting is measured', async () => {
    // Cached maps let the second and later badges draw in their first frames.
    const first = make()
    await first.ready
    const vertical = 'writing-mode:vertical-rl;width:240px;height:120px'
    const horizontal = 'writing-mode:horizontal-tb;width:120px;height:240px'
    const swaps = {
      ready: async (b, swap) => { await b.ready; swap() },
      delivery: (b, swap) => {
        const ro = new ResizeObserver(() => { ro.disconnect(); requestAnimationFrame(swap) })
        ro.observe(b.canvas)
      },
      onReady: () => {},
    }
    const failed = []
    for (const [from, to, size] of [[vertical, horizontal, '120x240'], [horizontal, vertical, '240x120']]) {
      for (const [name, start] of Object.entries(swaps)) {
        await wait(20)
        const host = document.createElement('div')
        host.style.cssText = from
        document.body.append(host)
        const swap = () => { host.style.cssText = to }
        const b = new Badge(host, { svg: art, onReady: name === 'onReady' ? swap : undefined })
        start(b, swap)
        await b.ready
        for (let i = 0; i < 10; i++) await nextFrame()
        const png = await createImageBitmap(await b.toBlob())
        const got = `${b.canvas.width}x${b.canvas.height}`
        if (got !== size || `${png.width}x${png.height}` !== size) failed.push(`${name}: expected ${size}, got ${got}`)
        b.destroy()
        host.remove()
      }
    }
    if (failed.length) throw new Error(failed.join('; '))
    return true
  })
  for (const fallback of [false, true]) {
    await check(`a failed load is reported once in every writing mode${fallback ? ' without WebGL2' : ''}`, async () => {
      const failed = []
      for (const mode of ['horizontal-tb', 'vertical-rl', 'vertical-lr']) {
        for (const svg of ['', 'data:image/svg+xml,<svg><path']) {
          const host = document.createElement('div')
          host.style.cssText = `writing-mode:${mode};width:240px;height:120px`
          document.body.append(host)
          let errors = 0
          const b = new Badge(host, { svg, onError() { errors++ } })
          const result = await settle(b.ready)
          for (let i = 0; i < 10; i++) await nextFrame()
          if (result !== 'rejected' || errors !== 1) failed.push(`${mode} "${svg}": ${result}, ${errors} errors`)
          // New artwork still recovers the same badge at the right size.
          b.update({ svg: art })
          for (let i = 0; i < 100 && !b.isReady; i++) await nextFrame()
          if (!b.isReady || errors !== 1 || b.canvas.width !== 240 || b.canvas.height !== 120) {
            failed.push(`${mode} "${svg}": no recovery, ${errors} errors, ${b.canvas.width}x${b.canvas.height}`)
          }
          b.destroy()
          host.remove()
        }
      }
      if (failed.length) throw new Error(failed.join('; '))
      return true
    }, fallback)
  }
  await check('vertical hosts without a width keep the default size', async () => {
    const mount = display => {
      const wrap = document.createElement('div')
      wrap.style.cssText = 'writing-mode:vertical-rl;width:400px;height:300px'
      const host = document.createElement('div')
      host.style.cssText = `height:200px;display:${display}`
      wrap.append(host)
      document.body.append(wrap)
      return new Badge(host, { svg: art })
    }
    const shown = mount('block')
    const hidden = mount('none')
    await nextFrame()
    hidden.host.style.display = 'block'
    await Promise.all([shown.ready, hidden.ready])
    for (let i = 0; i < 3; i++) await nextFrame()
    const sizes = [shown, hidden].map(b => `${b.host.clientWidth}x${b.host.clientHeight}/${b.canvas.width}x${b.canvas.height}`)
    if (sizes.some(size => size !== '160x200/160x200')) throw new Error(`got ${sizes.join(' ')}`)
    return true
  })
  await check('a vertical host stretched by its row keeps the row width', async () => {
    const row = document.createElement('div')
    row.style.cssText = 'writing-mode:vertical-rl;display:flex;height:300px'
    const sibling = document.createElement('div')
    sibling.style.cssText = 'width:200px;height:100px'
    const host = document.createElement('div')
    host.style.height = '120px'
    row.append(sibling, host)
    // A badge that loses its own width also takes the width of its row.
    const other = row.cloneNode(true)
    other.lastChild.style.width = '120px'
    document.body.append(row, other)
    const stretched = new Badge(host, { svg: art })
    const resized = new Badge(other.lastChild, { svg: art })
    await Promise.all([stretched.ready, resized.ready])
    for (let i = 0; i < 3; i++) await nextFrame()
    resized.host.style.width = ''
    for (let i = 0; i < 5; i++) await nextFrame()
    const sizes = [stretched, resized].map(b => `${b.host.parentElement.clientWidth}/${b.host.clientWidth}x${b.host.clientHeight}/${b.canvas.width}x${b.canvas.height}`)
    if (sizes.some(size => size !== '200/200x120/200x120')) throw new Error(`got ${sizes.join(' ')}`)
    return true
  })
  await check('an axis swap after two sizes in one frame is measured', async () => {
    const parent = document.createElement('div')
    const host = document.createElement('div')
    host.style.cssText = 'writing-mode:horizontal-tb;width:240px;height:120px'
    parent.append(host)
    document.body.append(parent)
    const b = new Badge(host, { svg: art })
    // Observed after the badge, so its change is measured again in the same frame.
    await new Promise(resolve => {
      const ro = new ResizeObserver(() => {
        ro.disconnect()
        host.style.cssText = 'writing-mode:vertical-rl;width:200px;height:100px'
        requestAnimationFrame(() => {
          host.style.cssText = 'writing-mode:horizontal-tb;width:100px;height:200px'
          resolve()
        })
      })
      ro.observe(parent)
    })
    await b.ready
    for (let i = 0; i < 10; i++) await nextFrame()
    if (b.canvas.width !== 100 || b.canvas.height !== 200) throw new Error(`got ${b.canvas.width}x${b.canvas.height}`)
    return true
  })
  await check('an axis swap by an earlier observer is measured', async () => {
    const host = document.createElement('div')
    host.style.cssText = 'writing-mode:vertical-rl;width:240px;height:120px'
    document.body.append(host)
    // Runs after layout but before the badge reads its first size.
    const ro = new ResizeObserver(() => {
      ro.disconnect()
      host.style.cssText = 'writing-mode:horizontal-tb;width:120px;height:240px'
    })
    ro.observe(host)
    const b = new Badge(host, { svg: art })
    await b.ready
    for (let i = 0; i < 10; i++) await nextFrame()
    if (b.canvas.width !== 120 || b.canvas.height !== 240) throw new Error(`got ${b.canvas.width}x${b.canvas.height}`)
    return true
  })
  await check('watching the writing mode leaves page transitions alone', async () => {
    const style = document.createElement('style')
    style.textContent = '.fade canvas { transition: opacity 50ms } .still * { transition: none !important }'
    document.head.append(style)
    const seen = []
    const mount = async name => {
      const b = make()
      b.host.className = name
      for (const type of ['transitionrun', 'transitionstart', 'transitionend', 'transitioncancel']) {
        b.host.addEventListener(type, event => seen.push(`${name} ${type} ${event.propertyName}`))
      }
      await b.ready
      b.host.style.cssText = 'writing-mode:vertical-rl;width:240px;height:120px'
      await wait(200)
      b.host.style.cssText = 'writing-mode:horizontal-tb;width:120px;height:240px'
      await wait(200)
      if (b.canvas.width !== 120 || b.canvas.height !== 240) seen.push(`${name} ${b.canvas.width}x${b.canvas.height}`)
      return b
    }
    const fade = await mount('fade')
    await mount('still')
    fade.canvas.style.opacity = '0.5'
    await wait(200)
    const expected = 'fade transitionrun opacity, fade transitionstart opacity, fade transitionend opacity'
    if (seen.join(', ') !== expected) throw new Error(`got ${seen.join(', ')}`)
    return true
  })
  await check('page transitions set on a mounted canvas still run', async () => {
    const style = document.createElement('style')
    style.textContent = '.leaving canvas { transition: opacity 50ms; opacity: 0 }'
    document.head.append(style)
    const b = make()
    await b.ready
    await nextFrame()
    const ended = new Promise(resolve => b.canvas.addEventListener('transitionend', event => resolve(event.propertyName)))
    b.host.className = 'leaving'
    if (await Promise.race([ended, wait(1500)]) !== 'opacity') throw new Error('the opacity transition did not run')

    // A transition set from script leaves later axis swaps measured.
    b.canvas.style.transition = 'opacity 1ms'
    for (const [css, size] of [
      ['writing-mode:vertical-rl;width:240px;height:120px', '240x120'],
      ['writing-mode:horizontal-tb;width:120px;height:240px', '120x240'],
    ]) {
      b.host.style.cssText = css
      for (let i = 0; i < 60 && `${b.canvas.width}x${b.canvas.height}` !== size; i++) await nextFrame()
      if (`${b.canvas.width}x${b.canvas.height}` !== size) throw new Error(`expected ${size}, got ${b.canvas.width}x${b.canvas.height}`)
    }
    return true
  })
  await check('moving a badge between writing modes in one turn swaps its canvas', async () => {
    const NativeObserver = window.ResizeObserver
    // Some browsers report only content boxes.
    class ContentObserver {
      constructor(callback) {
        this.native = new NativeObserver(entries => callback(entries.map(({ target, contentRect, contentBoxSize }) => ({ target, contentRect, contentBoxSize }))))
      }
      observe(target, options) {
        if (options) throw new TypeError('unsupported box')
        this.native.observe(target)
      }
      disconnect() { this.native.disconnect() }
    }
    const { defineBadgecraft } = await import(srcBase + 'element/index.ts')
    defineBadgecraft()
    const containers = {}
    for (const mode of ['vertical-rl', 'horizontal-tb']) {
      containers[mode] = document.createElement('div')
      containers[mode].style.cssText = `writing-mode:${mode};inline-size:120px;block-size:240px`
      document.body.append(containers[mode])
    }
    const sizes = { 'vertical-rl': '240x120', 'horizontal-tb': '120x240' }
    const failed = []
    for (const Observer of [NativeObserver, ContentObserver]) {
      window.ResizeObserver = Observer
      for (const [from, to] of [['vertical-rl', 'horizontal-tb'], ['horizontal-tb', 'vertical-rl']]) {
        for (const tag of ['div', 'badge-craft']) {
          const host = document.createElement(tag)
          host.style.cssText = 'display:block;inline-size:100%;block-size:100%'
          if (tag === 'badge-craft') host.setAttribute('src', 'data:image/svg+xml,' + encodeURIComponent(art.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')))
          containers[from].append(host)
          const badge = tag === 'div' ? new Badge(host, { svg: art }) : host.badge
          await badge.ready
          for (const mode of [from, to, from]) {
            containers[mode].append(host)
            await nextFrame()
            // A busy browser can deliver the resize a few frames late.
            for (let i = 0; i < 60 && `${badge.canvas.width}x${badge.canvas.height}` !== sizes[mode]; i++) await nextFrame()
            const png = await createImageBitmap(await badge.toBlob())
            const got = [`${badge.canvas.width}x${badge.canvas.height}`, `${png.width}x${png.height}`]
            png.close()
            if (got.some(size => size !== sizes[mode])) failed.push(`${tag} from ${from} in ${mode}: ${got.join('/')}`)
          }
          if (tag === 'div') badge.destroy()
          host.remove()
          if (host.childElementCount) failed.push(`${tag} kept ${host.childElementCount} elements after destroy`)
        }
      }
    }
    if (failed.length) throw new Error(failed.join('; '))
    return true
  })
  await check('page updates do not restart a slow fallback decode without native pixel boxes', async () => {
    const NativeObserver = window.ResizeObserver
    window.ResizeObserver = class {
      constructor(callback) {
        this.native = new NativeObserver(entries => callback(entries.map(({ target, contentRect }) => ({ target, contentRect }))))
      }
      observe(target, options) {
        if (options) throw new TypeError('unsupported box')
        this.native.observe(target)
      }
      disconnect() { this.native.disconnect() }
    }
    const decode = HTMLImageElement.prototype.decode
    let decodes = 0
    HTMLImageElement.prototype.decode = async function () { decodes++; await wait(300); return decode.call(this) }
    const b = make()
    let running = true
    let step = 0
    const tick = () => {
      document.body.style.setProperty('--step', String(++step))
      if (running) requestAnimationFrame(tick)
    }
    tick()
    const result = await settle(b.ready)
    running = false
    return result === 'ready' && decodes === 1 && b.canvas.width === 100 && b.canvas.height === 100
  }, true)
  await check('fixed grid items mount without a geometry read and still resize', async () => {
    const grid = document.createElement('div')
    grid.style.display = 'grid'
    const host = document.createElement('div')
    host.style.cssText = 'display:inline-block;width:48px;height:48px'
    grid.append(host)
    document.body.append(grid)
    let reads = 0
    const rects = host.getClientRects.bind(host)
    host.getClientRects = () => { reads++; return rects() }
    const b = new Badge(host, { svg: art })
    if (host.computedStyleMap && reads) return false
    if (await settle(b.ready) !== 'ready' || b.canvas.width !== 48 || b.canvas.height !== 48) return false
    host.style.width = '64px'
    await nextFrame()
    return b.canvas.width === 64 && b.canvas.height === 48
  })
  await check('host sizing honors inline layout, zero height and stylesheet overrides synchronously', async () => {
    const style = document.createElement('style')
    style.textContent = '.auto-height { height:auto !important } .collapsed { max-height:0 }'
    document.head.append(style)
    const mount = (display, height, className = '') => {
      const host = document.createElement('span')
      host.style.cssText = `display:${display};width:48px;height:${height}`
      host.className = className
      document.body.append(host)
      return new Badge(host, { svg: art })
    }
    const inline = mount('inline', '48px')
    const zero = mount('inline-block', '0px')
    const overridden = mount('inline-block', '48px', 'auto-height')
    const collapsed = mount('inline-block', '48px', 'collapsed')
    if (inline.host.style.display !== 'inline-block' || !zero.host.style.aspectRatio ||
        !collapsed.host.style.aspectRatio || !overridden.host.style.aspectRatio || overridden.host.clientHeight !== 48) return false
    const fixed = mount('inline-block', '48px')
    fixed.host.className = 'auto-height'
    await Promise.resolve()
    fixed.host.className = ''
    return !fixed.host.style.aspectRatio
  })
  await check('destroy suppresses late network rejection', async () => {
    const fetchOriginal = window.fetch
    window.fetch = async (...args) => { if (String(args[0]).includes('late.svg')) { await wait(100); throw new Error('offline') }; return fetchOriginal(...args) }
    let errors = 0
    const b = make({svg:'/late.svg', quality:64, onError(){errors++}})
    b.update({svg:'/late.svg?v=2'}); await wait(30); b.destroy(); await wait(200)
    return errors === 0 && await settle(b.ready) === 'rejected'
  })
  await check('rapid artwork updates keep the latest result', async () => {
    const b = make(); await b.ready
    const fetchOriginal = window.fetch
    window.fetch = async (...args) => { if (String(args[0]).includes('slow.svg')) { await wait(200); return new Response(art) }; return fetchOriginal(...args) }
    b.update({svg:'/slow.svg'}); await wait(20); b.update({svg:art.replace('20 10','40 40')}); await wait(500)
    const key = b.maps.key
    const c = make({svg:art.replace('20 10','40 40')}); await c.ready
    return key === c.maps.key
  })
  await check('a burst skips superseded bakes without canceling another badge’s shared textures', async () => {
    const at = i => ({ quality: 256, relief: { depth: i / 1000 } })
    const b = make(at(1)); await b.ready
    const renderer = b.renderer
    const acquire = renderer.acquireBadgeTextures
    // Hold completed acquisitions so the burst fills every slot even on fast workers.
    let release
    const gate = new Promise(resolve => { release = resolve })
    const started = []
    renderer.acquireBadgeTextures = async function(...args) {
      const job = acquire.apply(this, args)
      started.push(job)
      const lease = await job
      await gate
      return lease
    }
    for (let i = 2; i <= 30; i++) { b.update(at(i)); await wait(0) }
    renderer.acquireBadgeTextures = acquire
    const other = make(at(2)); await other.ready
    const shared = other.maps.value === (await started[0]).value
    release()
    while (b.pendingSize) await wait(10)
    const last = make(at(30)); await last.ready
    return started.length === 8 && shared && b.maps.value === last.maps.value
  })
  await check('a slider drag settles on its last step when workers are blocked', async () => {
    window.Worker = class { constructor() { throw new Error('blocked') } }
    const b = make(); await b.ready
    for (let i = 1; i <= 30; i++) { b.update({ relief: { depth: i / 500 } }); if (i % 10 === 0) await wait(16) }
    while (b.pendingSize) await wait(10)
    const c = make({ relief: { depth: 30 / 500 } }); await c.ready
    return b.maps.key === c.maps.key
  })
  await check('context loss during a slider drag restores the last step', async () => {
    const b = make(); await b.ready
    const renderer = b.renderer
    const ext = renderer.gl.getExtension('WEBGL_lose_context')
    const restored = new Promise(resolve => renderer.canvas.addEventListener('webglcontextrestored', resolve, {once:true}))
    const step = async (i) => { b.update({ relief: { depth: i / 500 } }); await wait(5) }
    for (let i = 1; i <= 5; i++) await step(i)
    ext.loseContext()
    for (let i = 6; i <= 10; i++) await step(i)
    await wait(100); ext.restoreContext(); await restored
    for (let i = 11; i <= 15; i++) await step(i)
    while (b.pendingSize || !b.env) await wait(10)
    b.toDataURL()
    const c = make({ relief: { depth: 15 / 500 } }); await c.ready
    return b.maps.value === c.maps.value && b.maps.value.generation === renderer.generation && renderer.gl.getError() === renderer.gl.NO_ERROR
  })
  await check('removing custom element artwork clears stale canvas', async () => {
    await import(srcBase + 'element/index.ts')
    const el = document.createElement('badge-craft'); el.setAttribute('src',art); document.body.append(el); await el.ready
    el.removeAttribute('src'); await wait(20); return !el.shadowRoot.querySelector('canvas')
  })
  await check('host updates reuse the serialized inline SVG', async () => {
    await import(srcBase + 'element/index.ts')
    const el = document.createElement('badge-craft')
    el.innerHTML = art.replace('<rect', '<title>A&nbsp;&amp;B</title><rect')
    const svg = el.querySelector('svg')
    document.body.append(el)
    await el.ready
    el.setAttribute('exposure', '1.1')
    const serialize = XMLSerializer.prototype.serializeToString
    let calls = 0
    XMLSerializer.prototype.serializeToString = function(node) {
      if (node === svg) calls++
      return serialize.call(this, node)
    }
    try {
      el.setAttribute('exposure', '1.2')
      el.options = { metal: 'silver' }
      return calls === 0 && el.badge.options.svg === serialize.call(new XMLSerializer(), svg)
    } finally {
      XMLSerializer.prototype.serializeToString = serialize
    }
  })
  await check('host updates pick up SVG property edits without mutation records', async () => {
    await import(srcBase + 'element/index.ts')
    for (const template of [false, true]) {
      const el = document.createElement('badge-craft')
      el.innerHTML = template ? `<template>${art}</template>` : art
      document.body.append(el)
      await el.ready
      const svg = (el.querySelector('template')?.content ?? el).querySelector('svg')
      const rect = svg.querySelector('rect')
      const edits = [
        () => rect.x.baseVal.value = 2,
        () => svg.viewBox.baseVal.width = 24,
        () => rect.className.baseVal = 'edited',
        () => rect.width.baseVal.value = 16,
        () => rect.transform.baseVal.appendItem(svg.createSVGTransform()),
      ]
      for (const [i, edit] of edits.entries()) {
        el.options = {} // Warm the cache for the current markup before each edit.
        edit()
        if (i % 2) el.options = { exposure: 1.1 }
        else el.setAttribute('exposure', String(1 + i / 10))
        if (el.badge.options.svg !== new XMLSerializer().serializeToString(svg)) {
          throw new Error(`Stale SVG after ${edit} (template=${template})`)
        }
      }
      el.remove()
    }
    return true
  })
  await check('custom element keeps inline and template SVG current across updates and reconnects', async () => {
    await import(srcBase + 'element/index.ts')
    for (const source of ['inline', 'template']) {
      const el = document.createElement('badge-craft')
      const markup = art.replace('<rect', '<title>First</title><rect')
      el.innerHTML = source === 'template' ? `<template>${markup}</template>` : markup
      const svg = () => (el.querySelector('template')?.content ?? el).querySelector('svg')
      const checkSvg = (step, expected = new XMLSerializer().serializeToString(svg())) => {
        if (el.badge?.options.svg !== expected) throw new Error(`${source} SVG mismatch after ${step}`)
      }
      document.body.append(el)
      await el.ready

      // isEqualNode ignores attribute order. Pending records must still invalidate the XML.
      el.options = {}
      const rect = svg().querySelector('rect')
      rect.removeAttribute('width')
      rect.setAttribute('width', '20')
      el.setAttribute('exposure', '1.1')
      checkSvg('attribute reordering')
      svg().querySelector('rect').setAttribute('fill', 'red')
      el.setAttribute('exposure', '1.2')
      checkSvg('same-turn attribute update')
      svg().querySelector('title').firstChild.data = 'Second'
      el.options = { exposure: 1.1 }
      checkSvg('same-turn options update')
      el.firstElementChild.replaceWith(el.firstElementChild.cloneNode(true))
      svg().setAttribute('id', 'replacement')
      el.removeAttribute('exposure')
      checkSvg('replacement')
      svg().setAttribute('id', 'observed')
      await Promise.resolve()
      checkSvg('editing the replacement')

      el.options = { svg: art }
      svg().setAttribute('id', 'overridden')
      await Promise.resolve()
      checkSvg('options override', art)
      el.options = {}
      checkSvg('clearing options')
      el.setAttribute('src', art)
      checkSvg('src override', art)
      svg().setAttribute('id', 'under-src')
      el.removeAttribute('src')
      checkSvg('removing src')

      el.remove()
      svg().setAttribute('id', 'moved')
      document.body.append(el)
      checkSvg('same-turn move')
      el.remove()
      await Promise.resolve()
      if (el.badge) return false
      svg().setAttribute('id', 'reattached')
      document.body.append(el)
      checkSvg('reattachment')
      svg().remove()
      await Promise.resolve()
      if (el.badge || el.shadowRoot.querySelector('canvas')) return false
      el.remove()
    }
    return true
  })
  await check('same-turn reconnect applies detached edits without replacing the canvas', async () => {
    await import(srcBase + 'element/index.ts')
    const el = document.createElement('badge-craft')
    el.setAttribute('src', art)
    document.body.append(el)
    await el.ready
    const canvas = el.shadowRoot.querySelector('canvas')
    el.remove()
    el.setAttribute('alt', 'Moved')
    el.options = { interaction: 'drag' }
    document.body.append(el)
    return el.shadowRoot.querySelector('canvas') === canvas && canvas.style.cursor === 'grab' && el.getAttribute('aria-label') === 'Moved'
  })
  await check('custom element follows template edits and replacement', async () => {
    await import(srcBase + 'element/index.ts')
    const el = document.createElement('badge-craft')
    const template = document.createElement('template')
    template.innerHTML = art
    el.append(template)
    document.body.append(el)
    await el.ready
    const before = el.toDataURL()
    template.content.querySelector('rect').setAttribute('fill', 'red')
    for (let i = 0; i < 50 && el.toDataURL() === before; i++) await wait(20)
    if (el.toDataURL() === before) return false
    const replacement = template.cloneNode(true)
    template.replaceWith(replacement)
    await wait(0)
    replacement.innerHTML = ''
    await wait(0)
    return !el.shadowRoot.querySelector('canvas')
  }, true)
  await check('custom element disconnect rejects pending initial readiness', async () => {
    await import(srcBase + 'element/index.ts')
    const el = document.createElement('badge-craft')
    el.options = {svg:art}
    document.body.append(el)
    el.remove()
    return await el.ready.then(() => false, error => error.name === 'AbortError')
  })
  await check('reduced motion suppresses programmatic spin and glint', async () => {
    const b = make(); await b.ready
    window.matchMedia = () => ({matches:true})
    b.spin(); b.glint()
    return !b.spinning && b.shineStart === -1
  })
  await check('lost pointer capture ends dragging without inertia', async () => {
    const b = make({interaction:'drag'}); await b.ready
    b.drag = {id:99, x:0, y:0, yaw:0, pitch:0, t:performance.now(), vx:1000}
    b.canvas.dispatchEvent(new PointerEvent('lostpointercapture',{pointerId:99}))
    return b.drag === null && !b.coasting && b.yaw.v === 0
  })
  await check('custom element updates and clears generated labels but preserves explicit labels', async () => {
    await import(srcBase + 'element/index.ts')
    const el = document.createElement('badge-craft')
    el.options = {svg: art}
    el.setAttribute('alt', 'First')
    document.body.append(el)
    await el.ready
    el.setAttribute('alt', 'Second')
    if (el.getAttribute('aria-label') !== 'Second') return false
    el.removeAttribute('alt')
    if (el.hasAttribute('aria-label')) return false
    el.setAttribute('aria-label', 'Explicit')
    el.setAttribute('alt', 'Third')
    return el.getAttribute('aria-label') === 'Explicit'
  })
} finally { await browser?.close(); await server.close() }
process.exitCode = failures ? 1 : 0
