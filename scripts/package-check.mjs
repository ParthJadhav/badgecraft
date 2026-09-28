// Run after pnpm build: exercise the package exports without a browser DOM.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { renderToString } from 'react-dom/server'
import { createElement } from 'react'
import { renderToString as renderVue } from 'vue/server-renderer'
import { createSSRApp, h } from 'vue'

const require = createRequire(import.meta.url)
for (const name of ['metallic-badge', 'metallic-badge/react', 'metallic-badge/vue', 'metallic-badge/element']) {
  await import(name)
  require(name)
  console.log(`✓ SSR ESM/CJS import: ${name}`)
}
const { MetallicBadge: ReactBadge } = await import('metallic-badge/react')
const react = renderToString(createElement(ReactBadge, { svg: '<svg/>', 'aria-label': 'Award' }))
assert.match(react, /aria-label="Award"/)
assert.match(react, /width:160px/)
const { MetallicBadge: VueBadge } = await import('metallic-badge/vue')
const vue = await renderVue(createSSRApp({ render: () => h(VueBadge, { svg: '<svg/>', alt: 'Award' }) }))
assert.match(vue, /aria-label="Award"/)
assert.match(vue, /width:160px/)
console.log('✓ React/Vue SSR placeholders and accessible labels')
