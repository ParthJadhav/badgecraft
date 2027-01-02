import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Studio } from '../playground/site/studio/Studio'

beforeEach(() => {
  vi.stubGlobal('location', { search: '?sample=google' })
  vi.stubGlobal('DOMParser', class {
    parseFromString() {
      return { querySelector: () => null, documentElement: { localName: 'svg' } }
    }
  })
})
afterEach(() => vi.unstubAllGlobals())

it('promises that artwork stays on the device right where it is added', () => {
  const html = renderToStaticMarkup(createElement(Studio, { library: { google: '<svg><circle/></svg>' } }))
  const step = html.match(/<section[^>]*aria-labelledby="step-artwork"[^]*?<\/section>/)?.[0] ?? ''
  expect(step).toContain('It stays on this device.')
  expect(step).toContain('Upload SVG')
  // Said once: no second promise at the far end of the settings.
  expect(html).not.toContain('never leaves this browser')
})
