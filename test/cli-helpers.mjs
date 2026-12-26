import { after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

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

export { cli, fixture, temp, run, svg, pngSize }
