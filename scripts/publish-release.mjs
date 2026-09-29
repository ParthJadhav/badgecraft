// Publish the exact tarball tested in this checkout. Releasing the bootstrap
// version on GitHub later is a no-op only if npm contains identical bytes.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'

const { name, version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const tarball = `artifacts/release/${name}-${version}.tgz`
const integrity = `sha512-${createHash('sha512').update(readFileSync(tarball)).digest('base64')}`
const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`, { signal: AbortSignal.timeout(30000) })
if (response.ok) {
  const published = await response.json()
  assert.equal(published.dist?.integrity, integrity, `${name}@${version} already exists with different contents; bump the version before publishing`)
  console.log(`${name}@${version} is already published with the same integrity. Nothing to publish.`)
} else {
  assert.equal(response.status, 404, `Registry lookup failed (${response.status}); refusing to publish without checking`)
  const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['publish', tarball, '--access', 'public'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
