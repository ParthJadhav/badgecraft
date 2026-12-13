// Keep the standalone CLI build intact. Only the Pages artifact redirects.
import { cp, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const root = 'https://www.parthjadhav.com/products/badgecraft'
const targets = {
  'index.html': '',
  'studio.html': '/studio',
  'react.html': '/docs#react',
  'vue.html': '/docs#vue-3',
  'element.html': '/docs#web-component-any-framework-or-plain-html',
}

if (process.argv.includes('--verify-live')) {
  for (const path of ['', '/studio', '/docs']) {
    const url = root + path
    const reply = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' })
    if (!reply.ok || !(await reply.text()).includes(`rel="canonical" href="${url}"`)) {
      throw new Error(`Portfolio destination not live at ${url}. Keeping the current Pages site.`)
    }
  }
}

const out = 'artifacts/pages'
await cp('dist/studio', out, { recursive: true })
await rename(join(out, 'studio.html'), join(out, 'studio-legacy.html'))
for (const [file, suffix] of Object.entries(targets)) {
  const url = root + suffix
  const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Badgecraft has moved</title>
<link rel="canonical" href="${url}">
<noscript><meta http-equiv="refresh" content="0; url=${url}"></noscript>
<script>
  const destination = new URL('${url}')
  const query = new URLSearchParams(location.search)
  for (const key of ['sample', 'metal']) {
    if (query.has(key)) destination.searchParams.set(key, query.get(key))
  }
  if (!destination.hash) destination.hash = location.hash
  location.replace(destination.href)
</script></head>
<body><a href="${url}">Continue to Badgecraft</a></body></html>\n`
  await writeFile(join(out, file), page)
}
