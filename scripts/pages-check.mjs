// Exercise the artifact visitors get, including scripts, noscript links and fixed origins.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

const root = 'https://www.parthjadhav.com/products/badgecraft'
const pages = new URL('../artifacts/pages/', import.meta.url)
const legacy = await readFile(new URL('studio-legacy.html', pages))
assert.deepEqual(legacy, await readFile(new URL('../dist/studio/studio.html', import.meta.url)))

for (const [name, route] of [
  ['index', ''], ['studio', '/studio'], ['react', '/docs#react'],
  ['vue', '/docs#vue-3'], ['element', '/docs#web-component-any-framework-or-plain-html'],
]) {
  const html = await readFile(new URL(name + '.html', pages), 'utf8')
  assert.ok(html.includes('content="0; url=' + root + route + '"'))
  const script = html.match(/<script>([\s\S]+?)<\/script>/)[1]
  for (const search of ['', '?sample=luna&metal=gold&return=https://example.org/&custom=private']) {
    let destination
    const location = { search, hash: '#examples', replace(value) { destination = new URL(value) } }
    runInNewContext(script, { URL, URLSearchParams, location }, { timeout: 1000 })
    const expected = new URL(root + route)
    assert.equal(destination.origin + destination.pathname, expected.origin + expected.pathname)
    assert.equal(destination.hash, expected.hash || '#examples')
    assert.equal(destination.search, search ? '?sample=luna&metal=gold' : '')
  }
}
console.log('Verified five redirects, query allowlist, fragments, no-script destinations and legacy editor')
