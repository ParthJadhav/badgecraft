import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
assert.equal(process.env.GITHUB_REF_TYPE, 'tag', 'Publishing requires a version tag')
assert.equal(process.env.GITHUB_REF_NAME, `v${version}`, 'Release tag must match package.json version')
assert.match(version, /^\d+\.\d+\.\d+$/, 'This workflow only publishes stable versions to latest')
console.log(`Publishing metallic-badge@${version}`)
