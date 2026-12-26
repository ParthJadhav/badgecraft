import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('..', import.meta.url))
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
let copy: string

// Outside the repository there is no node_modules, so importing playwright-core fails.
beforeAll(() => {
  copy = mkdtempSync(join(tmpdir(), 'badgecraft-cli-'))
  cpSync(join(root, 'cli'), join(copy, 'cli'), { recursive: true })
  cpSync(join(root, 'package.json'), join(copy, 'package.json'))
})
afterAll(() => rmSync(copy, { recursive: true, force: true }))

describe('CLI commands that do not export', () => {
  it.each([
    [['--help'], 'badgecraft icon.svg [options]'],
    [['--version'], `${version}\n`],
    [['studio', '--help'], 'Usage: badgecraft studio'],
  ])('%j runs without loading Playwright', (args, expected) => {
    const result = spawnSync(process.execPath, [join(copy, 'cli/index.mjs'), ...args], { encoding: 'utf8' })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain(expected)
  }, 30_000)
})
