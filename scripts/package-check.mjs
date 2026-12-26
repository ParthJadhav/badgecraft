// Run after pnpm build: exercise the package exports without a browser DOM.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile, readdir, access } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { renderToString } from 'react-dom/server'
import { createElement } from 'react'
import { renderToString as renderVue } from 'vue/server-renderer'
import { createSSRApp, h } from 'vue'

const require = createRequire(import.meta.url)
const packageRoot = new URL('./', pathToFileURL(require.resolve('badgecraft/package.json')))
const manifest = JSON.parse(await readFile(new URL('package.json', packageRoot), 'utf8'))
// Check every runtime and declaration target, including condition branches that
// this Node process does not select (notably CommonJS declaration files).
async function checkTargets(value) {
  if (typeof value === 'string') {
    assert.ok(value.startsWith('./'), `local export target: ${value}`)
    await access(new URL(value, packageRoot))
  } else {
    for (const child of Object.values(value)) await checkTargets(child)
  }
}
await checkTargets(manifest.exports)
for (const file of await readdir(new URL('dist/', packageRoot))) {
  if (!/\.c?js$/.test(file)) continue
  const code = await readFile(new URL(`dist/${file}`, packageRoot), 'utf8')
  assert.ok(!code.includes('// Equirectangular mapping.'), `${file} retained shader comments`)
}
for (const file of ['dist/react.js', 'dist/react.cjs']) {
  assert.match(await readFile(new URL(file, packageRoot), 'utf8'), /^['"]use client['"];/,
    `${file} retains the React Server Components client boundary`)
}
const { renderBadge } = await import('badgecraft/node')
assert.equal(typeof renderBadge, 'function')
console.log('✓ All export targets, declaration branches, Node import, and React client boundaries')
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
