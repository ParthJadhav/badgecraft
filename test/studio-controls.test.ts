import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ButtonLabel } from '../playground/site/studio/controls'
import { Inspector } from '../playground/site/studio/Inspector'
import { defaultState, type StudioState } from '../playground/site/studio/model'

// The Studio imports the package entry; stand in for the client so no built worker is needed.
vi.mock('../src/bake/client', () => ({ bakeAsync: vi.fn() }))

const inspector = (patch: Partial<StudioState> = {}) =>
  renderToStaticMarkup(createElement(Inspector, { state: { ...defaultState(), ...patch }, library: {}, error: null, edit: () => {}, onFile: () => {} }))
const backplate = (html: string) => html.slice(html.indexOf('>Backplate<'), html.indexOf('>Frame<'))

it('offers pasting beside uploading and keeps the closed field in the page', () => {
  const html = inspector()
  const toggle = html.match(/<button[^>]*aria-expanded="false"[^>]*aria-controls="([^"]+)"[^>]*>.*?<\/button>/)
  expect(toggle?.[0]).toContain('Paste SVG code')
  expect(html.indexOf('Upload SVG')).toBeLessThan(html.indexOf('Paste SVG code'))
  const field = html.match(/<div class="paste"[^>]*>/)?.[0]
  expect(field).toContain(`id="${toggle?.[1]}"`)
  expect(field).toContain('hidden=""')
  expect(html).toContain('name="custom"')
  expect(inspector({ artwork: 'custom', custom: '<svg/>' })).toContain('Edit SVG code')
})

it('shows a custom backplate colour in its row', () => {
  const preset = backplate(inspector())
  expect(preset).not.toContain('customized')
  expect(preset).not.toContain('is-picked')
  const custom = backplate(inspector({ baseColor: '#b0286e' }))
  expect(custom).toContain('customized')
  expect(custom).toMatch(/is-picked"[^>]*--picked:#b0286e/)
  expect(custom).toContain('name="baseColor" value="#b0286e"')
})

it('reserves the width of every button label but shows one', () => {
  const html = renderToStaticMarkup(createElement(ButtonLabel, { labels: ['Download PNG', 'Rendering…'], current: 'Rendering…' }))
  expect(html).toBe('<span class="btn-label"><span class="is-idle">Download PNG</span><span>Rendering…</span></span>')
})
