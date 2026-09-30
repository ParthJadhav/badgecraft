import assert from 'node:assert/strict'
import { test } from 'node:test'
import { request } from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { startStudio } from '../cli/studio.mjs'

const cli = fileURLToPath(new URL('../cli/index.mjs', import.meta.url))
const http = (url, options) => new Promise((accept, reject) => {
  const req = request(url, options, (res) => { res.resume(); res.on('end', () => accept(res.statusCode)) })
  req.on('error', reject); req.end()
})
const stop = (server) => new Promise((accept) => { server.close(accept); server.closeAllConnections() })

test('Studio serves the built editor, gallery, and local artwork', async () => {
  const { server, url } = await startStudio({ port: 0 })
  try {
    const response = await fetch(url)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /text\/html/)
    const html = await response.text()
    assert.match(html, /<title>Badge Studio/)
    assert.doesNotMatch(html, /@vite|studio\.ts/)
    assert.match(await (await fetch(`${url}/index.html`)).text(), /Turn any SVG into a 3D badge/)
    assert.match(await (await fetch(`${url}/logos/google.svg`)).text(), /<svg/)
    const head = await fetch(url, { method: 'HEAD' })
    assert.equal(await head.text(), '')
    assert.equal(Number(head.headers.get('content-length')), Buffer.byteLength(html))
    const script = html.match(/src="([^"]+\.js)"/)[1]
    assert.equal((await fetch(new URL(script, url))).status, 200)
  } finally { await stop(server) }
})

test('Studio refuses traversal, unknown files, foreign hosts, and writes', async () => {
  const { server, url } = await startStudio({ port: 0 })
  try {
    for (const path of ['/../package.json', '/%2e%2e/package.json', '/assets/%2e%2e/%2e%2e/index.js', '/%5c..%5cpackage.json', '/%00', '/%zz']) {
      assert.equal(await http(url, { path }), 400, path)
    }
    assert.equal(await http(url, { path: '/package.json' }), 404)
    assert.equal(await http(url, { path: '/missing.js' }), 404)
    assert.equal(await http(url, { method: 'POST' }), 405)
    assert.equal(await http(url, { headers: { Host: 'untrusted.example' } }), 403)
  } finally { await stop(server) }
})

test('CLI starts from another directory and shuts down on SIGTERM', { timeout: 15000 }, async () => {
  const child = spawn(process.execPath, [cli, 'studio', '--port', '0'], { cwd: tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] })
  const exited = once(child, 'exit')
  try {
    const url = await new Promise((accept, reject) => {
      let output = ''
      child.stdout.on('data', (data) => { output += data; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) accept(match[0]) })
      child.once('error', reject)
      child.once('exit', (code) => reject(new Error(`Studio exited before startup: ${code}`)))
    })
    assert.equal((await fetch(url)).status, 200)
    child.kill('SIGTERM')
    const [code] = await exited
    // Windows terminates on SIGTERM instead of running Unix signal handlers.
    if (process.platform !== 'win32') assert.equal(code, 0)
    await assert.rejects(fetch(url))
  } finally { child.kill() }
})

test('CLI explains invalid options and occupied ports', async () => {
  const { server, url } = await startStudio({ port: 0 })
  try {
    for (const [args, message] of [
      [['--port=-1'], /--port must be/], [['--port', '65536'], /port must be/],
      [['--port', new URL(url).port], /is in use/], [['--host', '0.0.0.0'], /Unknown option/],
    ]) {
      const child = spawn(process.execPath, [cli, 'studio', ...args])
      let stderr = ''; child.stderr.on('data', (data) => { stderr += data })
      assert.equal((await once(child, 'exit'))[0], 1)
      assert.match(stderr, message)
    }
  } finally { await stop(server) }
})
