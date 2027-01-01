import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { link, mkdir, mkdtemp, readdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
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

test('SVG with a namespace prefix or no namespace renders like plain SVG', async () => {
  const options = { size: 96 }
  const plain = await renderBadge('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>', options)
  pngSize(plain, 96)
  const prefixed = '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><svg:circle cx="5" cy="5" r="4"/></svg:svg>'
  assert.deepEqual(await renderBadge(prefixed, options), plain)
  assert.deepEqual(await renderBadge('<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>', options), plain)
  const input = join(temp, 'prefixed.svg')
  await writeFile(input, prefixed)
  await run([input, '-s', '96'])
  assert.deepEqual(await readFile(join(temp, 'prefixed.badge.png')), plain)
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

async function batch(names, content = svg) {
  const dir = await mkdtemp(join(temp, 'batch-'))
  const inputs = names.map((name) => join(dir, name))
  for (const input of inputs) {
    await mkdir(dirname(input), { recursive: true })
    await writeFile(input, content)
  }
  return { dir, inputs }
}

test('--out-dir collects badges for several files or one', async () => {
  const { dir, inputs } = await batch(['a/one.svg', 'b/two.svg'])
  const out = join(dir, 'new', 'badges')
  await run([...inputs, '--out-dir', out, '-s', '64'])
  assert.deepEqual((await readdir(out)).sort(), ['one.badge.png', 'two.badge.png'])
  for (const name of await readdir(out)) pngSize(await readFile(join(out, name)), 64)
  const single = join(dir, 'single')
  await run([inputs[0], '--out-dir', single, '-s', '64'])
  pngSize(await readFile(join(single, 'one.badge.png')), 64)
})

test('a batch continues past bad files and existing outputs, then lists the failures', async () => {
  const { dir, inputs: [bad, taken, good] } = await batch(['bad.svg', 'taken.svg', 'good.svg'])
  const missing = join(dir, 'missing.svg')
  await writeFile(bad, '<svg><invalid')
  await writeFile(join(dir, 'taken.badge.png'), 'keep me')
  await assert.rejects(run([bad, missing, taken, good, '-s', '64']), ({ code, stderr }) => {
    assert.equal(code, 1)
    assert.match(stderr, /3 of 4 files failed:/)
    const summary = stderr.slice(stderr.indexOf('files failed:'))
    assert.match(summary, /bad\.svg: .*valid SVG/)
    assert.match(summary, /missing\.svg: ENOENT/)
    assert.match(summary, /taken\.svg: Output already exists/)
    assert.doesNotMatch(summary, /good\.svg/)
    return true
  })
  pngSize(await readFile(join(dir, 'good.badge.png')), 64)
  assert.equal(await readFile(join(dir, 'taken.badge.png'), 'utf8'), 'keep me')
  await assert.rejects(readFile(join(dir, 'bad.badge.png')), { code: 'ENOENT' })
})

test('a batch reports an invalid parent directory without blocking valid inputs', async () => {
  const { dir, inputs: [good, file] } = await batch(['good.svg', 'regular-file'])
  const bad = join(file, 'missing.svg')
  await assert.rejects(run([good, bad, '-s', '64']), ({ code, stderr }) => {
    assert.equal(code, 1)
    assert.match(stderr, /1 of 2 files failed:/)
    assert.ok(stderr.includes(`${bad}: `), stderr)
    return true
  })
  pngSize(await readFile(join(dir, 'good.badge.png')), 64)
})

test('a batch protects every existing output and replaces each with --force', async () => {
  const { dir, inputs } = await batch(['one.svg', 'two.svg'])
  for (const name of ['one', 'two']) await writeFile(join(dir, `${name}.badge.png`), 'keep me')
  await assert.rejects(run(inputs), ({ code, stderr }) => {
    assert.equal(code, 1)
    assert.match(stderr, /2 of 2 files failed:/)
    assert.equal(stderr.match(/Output already exists/g).length, 2)
    return true
  })
  for (const name of ['one', 'two']) assert.equal(await readFile(join(dir, `${name}.badge.png`), 'utf8'), 'keep me')
  const { stdout, stderr } = await run([...inputs, '-s', '64', '--force'])
  assert.equal(stdout, '')
  assert.equal(stderr.match(/^Created /gm).length, 2)
  for (const name of ['one', 'two']) pngSize(await readFile(join(dir, `${name}.badge.png`)), 64)
})

test('inputs that share an output are rejected before rendering', async () => {
  const { dir, inputs: [first, second, other] } = await batch(['a/star.svg', 'b/star.svg', 'other.svg'])
  const out = join(dir, 'out')
  await assert.rejects(run([other, first, second, '--out-dir', out]), ({ code, stderr }) => {
    assert.equal(code, 1)
    assert.ok(stderr.includes(`${first} and ${second} would both write to ${join(out, 'star.badge.png')}`), stderr)
    return true
  })
  await assert.rejects(readdir(out), { code: 'ENOENT' })
  await assert.rejects(run([first, first]), /would both write to/)
  if (['darwin', 'win32'].includes(process.platform)) {
    await assert.rejects(run([first, join(dir, 'b', 'STAR.svg'), '--out-dir', out]), /would both write to/)
  }
  const source = join(dir, 'other.badge.png')
  await writeFile(source, svg)
  await assert.rejects(run([other, source, '--force']), /would overwrite another input/)
  assert.equal(await readFile(source, 'utf8'), svg)
})

test('a forced batch stops before writing if an output is hard-linked to another input', async () => {
  const { dir, inputs } = await batch(['first.svg', 'a.svg', 'b.svg'])
  const output = join(dir, 'a.badge.png')
  await link(inputs[2], output)
  const args = [...inputs, '--force', '-s', '64']
  await assert.rejects(run(args), { code: 1, stderr: /would overwrite another input/ })
  assert.equal(await readFile(inputs[2], 'utf8'), svg)
  await assert.rejects(readFile(join(dir, 'first.badge.png')), { code: 'ENOENT' })

  await rm(output)
  await run(args)
  for (const name of ['first', 'a', 'b']) pngSize(await readFile(join(dir, `${name}.badge.png`)), 64)
})

test('batch flag combinations are rejected before rendering', async () => {
  const { dir, inputs } = await batch(['one.svg', 'two.svg'])
  const out = join(dir, 'out')
  for (const [args, message] of [
    [[...inputs, '-o', join(dir, 'badge.png')], /--output accepts one SVG file/],
    [[inputs[0], '-o', join(dir, 'badge.png'), '--out-dir', out], /either --output or --out-dir/],
    [[...inputs, '--out-dir', ''], /--out-dir must name a folder/],
    [[inputs[0], '-'], /Stdin \(-\) cannot be combined/],
    [['-', '--out-dir', out], /Stdin \(-\) cannot be combined/],
    [[...inputs, '--format', 'webp'], /output extension must match --format/],
    [[...inputs, '--metal', 'made-up'], /^badgecraft: Unknown metal/],
  ]) await assert.rejects(run(args), ({ code, stderr }) => code === 1 && message.test(stderr) && !/files failed/.test(stderr), args.join(' '))
  assert.deepEqual((await readdir(dir)).sort(), ['one.svg', 'two.svg'])
})
