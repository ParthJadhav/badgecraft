import { MetallicBadge } from 'metallic-badge'
import { samples } from './samples'

declare global {
  interface Window {
    __badges: MetallicBadge[]
    __ready: boolean
  }
}

const params = new URLSearchParams(location.search)
const only = params.get('only')?.split(',')
const size = Number(params.get('size') || 200)
const grid = document.getElementById('grid')!
if (params.has('light')) document.body.classList.add('light')
grid.style.setProperty('--size', `${size}px`)

const list = samples.filter((s) => !only || only.includes(s.id))
window.__badges = []
const readies: Promise<void>[] = []

for (const sample of list) {
  const card = document.createElement('div')
  card.className = 'card'
  const host = document.createElement('div')
  host.className = 'badge'
  host.setAttribute('aria-label', sample.title)
  host.style.width = host.style.height = `${size}px`
  const title = document.createElement('div')
  title.className = 'title'
  title.textContent = sample.title
  const sub = document.createElement('div')
  sub.className = 'sub'
  sub.textContent = sample.sub
  const edit = document.createElement('a')
  edit.className = 'edit-badge'
  edit.href = `./studio.html?sample=${encodeURIComponent(sample.id)}`
  edit.textContent = 'Open in Studio ↗'
  edit.setAttribute('aria-label', `Open ${sample.title} in Studio`)
  card.append(host, title, sub, edit)
  grid.appendChild(card)

  const overrides = params.get('opts') ? JSON.parse(params.get('opts')!) : {}
  const badge = new MetallicBadge(host, {
    ...sample.options,
    ...overrides,
    onError: (e) => console.error(`[${sample.id}]`, e),
  })
  window.__badges.push(badge)
  readies.push(badge.ready)
}

Promise.all(readies).then(() => {
  window.__ready = true
})
