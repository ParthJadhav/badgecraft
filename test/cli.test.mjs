import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderBadge } from '../cli/render.mjs'

const exec = promisify(execFile)
const cli = fileURLToPath(new URL('../cli/index.mjs', import.meta.url))
const fixture = fileURLToPath(new URL('./fixtures/star.svg', import.meta.url))
const temp = await mkdtemp(join(tmpdir(), 'badgecraft-cli-'))
after(() => rm(temp, { recursive: true, force: true }))
const run = (args, options = {}) => exec(process.execPath, [cli, ...args], { timeout: 90000, ...options })
const svg = await readFile(fixture, 'utf8')

function pngSize(data, size) {
  assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(data.readUInt32BE(16), size)
  assert.equal(data.readUInt32BE(20), size)
  assert.ok(data.length > 1000, 'render contains image data')
}

test('help, version and material discovery need no browser', async () => {
  assert.match((await run(['--help'])).stdout, /Usage:/)
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal((await run(['--version'])).stdout.trim(), pkg.version)
  const presets = (await run(['--list-presets'])).stdout
  assert.match(presets, /gold/)
  assert.match(presets, /holographic/)
  assert.match(presets, /^glass$/m)
})

test('reject invalid arguments before launching Chrome', async () => {
  for (const args of [[], [fixture, '--size', '0'], [fixture, '--size', '20.5'], [fixture, '--size', ''], [fixture, '--metal', 'made-up'], [fixture, '--frame', 'triangle'], [fixture, '--format', 'svg'], [fixture, '--environment', 'https://example.com'], [fixture, '--yaw', 'NaN'], [fixture, '--output', fixture, '--force'], [fixture, '--unknown'], [fixture, '--format', 'jpeg', '-o', 'wrong.png']]) {
    await assert.rejects(run(args), (error) => error.code === 1 && /badgecraft:/.test(error.stderr))
  }
})

test('render PNG to nested paths, protect existing files, and support explicit overwrite', async () => {
  const output = join(temp, 'folder with spaces', 'gold.png')
  await run([fixture, '-o', output, '-s', '128'])
  const gold = await readFile(output)
  pngSize(gold, 128)
  await assert.rejects(run([fixture, '-o', output]), /Output already exists/)
  assert.deepEqual(await readFile(output), gold)
  await run([fixture, '-o', output, '-s', '128', '--metal', 'silver', '--force'])
  const silver = await readFile(output)
  pngSize(silver, 128)
  assert.notDeepEqual(gold, silver, 'material changes rendered pixels')
})

test('default output filename is next to the SVG', async () => {
  const input = join(temp, 'default.svg')
  await writeFile(input, svg)
  await run([input, '-s', '96'])
  pngSize(await readFile(join(temp, 'default.badge.png')), 96)
})

test('stdin and binary stdout stay clean', async () => {
  const data = await new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [cli, '-', '-o', '-', '-s', '128'], { encoding: 'buffer', timeout: 90000 }, (error, stdout, stderr) => {
      if (error) return reject(error)
      assert.equal(stderr.length, 0)
      resolve(stdout)
    })
    child.stdin.end(svg)
  })
  pngSize(data, 128)
})

test('Node API exports WebP and JPEG', async () => {
  const webp = await renderBadge(svg, { size: 96, format: 'webp', metal: 'copper' })
  assert.equal(webp.subarray(0, 4).toString(), 'RIFF')
  assert.equal(webp.subarray(8, 12).toString(), 'WEBP')
  const jpeg = await renderBadge(svg, { size: 96, format: 'jpeg', background: '#fff', frame: 'circle' })
  assert.equal(jpeg.subarray(0, 3).toString('hex'), 'ffd8ff')
})

test('invalid SVG, invisible artwork and invalid colors fail without creating output', async () => {
  await assert.rejects(renderBadge('<svg><invalid', { size: 64 }), /valid SVG/)
  await assert.rejects(renderBadge('<svg viewBox="0 0 100 100"/>', { size: 64 }), /no visible artwork/)
  await assert.rejects(renderBadge(svg, { size: 64, background: 'not-a-color' }), /valid CSS color/)
  const bad = join(temp, 'invalid.svg')
  const output = join(temp, 'should-not-exist.png')
  await writeFile(bad, '<svg><invalid')
  await assert.rejects(run([bad, '-o', output]), /valid SVG/)
  await assert.rejects(readFile(output), { code: 'ENOENT' })
})

test('missing Chrome provides actionable setup instructions', async () => {
  await assert.rejects(renderBadge(svg, { executablePath: join(temp, 'missing-chrome') }), /Install Chrome or set BADGECRAFT_CHROME_PATH/)
})

test('API validates bounds and rejects network environments', async () => {
  for (const options of [{ size: 3000 }, { size: NaN }, { timeout: Infinity }, { imageQuality: 3 }, { format: 'svg' }, { environment: 'https://example.com/env.hdr' }]) {
    await assert.rejects(renderBadge(svg, options))
  }
})

test('SVG cannot execute handlers or contact external resources', async () => {
  const { createServer } = await import('node:http')
  const server = createServer((_request, response) => { requests++; response.end('blocked') })
  let requests = 0
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const url = `http://127.0.0.1:${server.address().port}`
    const hostile = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" onload="fetch('${url}/handler')"><script>fetch('${url}/script')</script><style>@import url('${url}/css');</style><image href="${url}/image" width="100" height="100"/><circle cx="50" cy="50" r="35" fill="white"/></svg>`
    pngSize(await renderBadge(hostile, { size: 96 }), 96)
    assert.equal(requests, 0, 'no requests reach even a localhost server')
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('oversized files are rejected before Chrome starts', async () => {
  const input = join(temp, 'huge.svg')
  await writeFile(input, '<svg>' + ' '.repeat(10 * 1024 * 1024) + '</svg>')
  await assert.rejects(run([input]), /10 MiB input limit/)
})
