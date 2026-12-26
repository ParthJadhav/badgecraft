import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { temp, run, svg, pngSize } from './cli-helpers.mjs'

async function batch(names, content = svg) {
  const dir = await mkdtemp(join(temp, 'batch-'))
  const inputs = names.map((name) => join(dir, name))
  for (const input of inputs) {
    await mkdir(dirname(input), { recursive: true })
    await writeFile(input, content)
  }
  return { dir, inputs }
}

test('several files each get a badge next to the SVG', async () => {
  const { dir, inputs } = await batch(['one.svg', 'two.svg'])
  const { stdout, stderr } = await run([...inputs, '-s', '64'])
  assert.equal(stdout, '')
  assert.equal(stderr.match(/^Created /gm).length, 2)
  for (const name of ['one', 'two']) pngSize(await readFile(join(dir, `${name}.badge.png`)), 64)
})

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
  await run([taken, good, '-s', '64', '--force'])
  pngSize(await readFile(join(dir, 'taken.badge.png')), 64)
})

test('a batch reports every existing output without needing Chrome', async () => {
  const { dir, inputs } = await batch(['one.svg', 'two.svg'])
  for (const name of ['one', 'two']) await writeFile(join(dir, `${name}.badge.png`), 'keep me')
  await assert.rejects(run(inputs), ({ code, stderr }) => {
    assert.equal(code, 1)
    assert.match(stderr, /2 of 2 files failed:/)
    assert.equal(stderr.match(/Output already exists/g).length, 2)
    return true
  })
  for (const name of ['one', 'two']) assert.equal(await readFile(join(dir, `${name}.badge.png`), 'utf8'), 'keep me')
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
