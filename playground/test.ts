// Edge cases exercised by scripts/browser-check.mjs.
import { Badgecraft, type BadgeOptions } from 'badgecraft'

const svgElement = new DOMParser().parseFromString(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#0af"/></svg>',
  'image/svg+xml',
).documentElement as unknown as SVGElement

const cases: Record<string, Omit<BadgeOptions, 'onReady' | 'onError'> & { expectError?: boolean }> = {
  noViewBox: { svg: '<svg width="40" height="40"><rect x="4" y="4" width="32" height="32" rx="6" fill="#e33" stroke="#fff" stroke-width="3"/></svg>' },
  noSize: { svg: '<svg><circle cx="50" cy="50" r="30" fill="#3c6"/></svg>' },
  useSymbol: {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">
      <defs><symbol id="s" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" stroke="#fff" stroke-width="1" fill="#f90"/></symbol></defs>
      <use xlink:href="#s" x="0" y="0" width="50" height="50"/><use href="#s" x="50" y="50" width="50" height="50" data-material="accent"/></svg>`,
  },
  styleClasses: {
    svg: `<svg viewBox="0 0 100 100"><style>.a{fill:#7b5cff}.b{fill:none;stroke:#fff;stroke-width:6}</style>
      <circle class="a" cx="50" cy="50" r="40"/><path class="b" d="M20 50h60M50 20v60"/></svg>`,
  },
  currentColor: { svg: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2l3 7h7l-6 4 2 8-6-5-6 5 2-8-6-4h7z"/></svg>', color: '#ff3b30', mode: 'cloisonne', frame: 'circle' },
  text: { svg: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="45" fill="#123"/><text x="50" y="64" font-size="42" text-anchor="middle" fill="#fc0" font-family="Arial">A+</text></svg>' },
  image: {
    svg: `<svg viewBox="0 0 10 10"><image width="10" height="10" href="data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="red"/></svg>')}"/></svg>`,
  },
  dataUrl: { svg: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8" fill="#0c8"/></svg>')}` },
  element: { svg: svgElement },
  url: { svg: '/fixtures/svgs/star.svg', frame: 'star' },
  hdr: { svg: '/fixtures/svgs/lightning.svg', environment: { url: '/env/studio.hdr' } },
  materials: { svg: '/fixtures/svgs/rainbow.svg', metal: 'brushed-silver', enamel: { preset: 'pearl' }, base: 'obsidian' },
  holographic: { svg: '/fixtures/svgs/trophy.svg', frame: 'octagon', metal: 'holographic', environment: 'neon' },
  embossed: { svg: '/fixtures/svgs/parks.svg', mode: 'embossed', metal: 'copper', relief: { profile: 'chamfer' } },
  invalid: { svg: '<svg><path d="M0 0"', expectError: true },
  missing: { svg: '/fixtures/svgs/does-not-exist.svg', expectError: true },
}

declare global {
  interface Window {
    __results: Record<string, { expectError: boolean; result: 'ready' | string }>
    __ready: boolean
    __cases: Record<string, Badgecraft>
  }
}

window.__results = {}
window.__cases = {}
const grid = document.getElementById('grid')!
const done: Promise<void>[] = []
for (const [name, { expectError, ...options }] of Object.entries(cases)) {
  const host = document.createElement('div')
  host.className = 'card'
  host.innerHTML = `<div class="badge" style="width:150px;height:150px"></div><div class="sub">${name}</div>`
  grid.appendChild(host)
  done.push(
    new Promise<void>((resolve) => {
      window.__cases[name] = new Badgecraft(host.firstElementChild as HTMLElement, {
        ...options,
        onReady: () => {
          window.__results[name] = { expectError: !!expectError, result: 'ready' }
          resolve()
        },
        onError: (e) => {
          window.__results[name] = { expectError: !!expectError, result: `error: ${e.message}` }
          resolve()
        },
      })
    }),
  )
}
Promise.all(done).then(() => (window.__ready = true))
