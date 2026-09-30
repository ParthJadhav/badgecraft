// Run after pnpm build: exercise the package exports without a browser DOM.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { renderToString } from 'react-dom/server'
import { createElement } from 'react'
import { renderToString as renderVue } from 'vue/server-renderer'
import { createSSRApp, h } from 'vue'

const require = createRequire(import.meta.url)
for (const name of ['badgecraft', 'badgecraft/react', 'badgecraft/vue', 'badgecraft/element']) {
  await import(name)
  require(name)
  console.log(`✓ SSR ESM/CJS import: ${name}`)
}
const { Badgecraft: ReactBadge } = await import('badgecraft/react')
const react = renderToString(createElement(ReactBadge, { svg: '<svg/>', 'aria-label': 'Award' }))
assert.match(react, /aria-label="Award"/)
assert.match(react, /width:160px/)
const { Badgecraft: VueBadge } = await import('badgecraft/vue')
const vue = await renderVue(createSSRApp({ render: () => h(VueBadge, { svg: '<svg/>', alt: 'Award' }) }))
assert.match(vue, /aria-label="Award"/)
assert.match(vue, /width:160px/)
console.log('✓ React/Vue SSR placeholders and accessible labels')
