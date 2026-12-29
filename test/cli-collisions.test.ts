import { spawnSync } from 'node:child_process'
import { linkSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'

test('a forced batch rejects an output hard-linked to a later SVG before rendering', () => {
  const dir = mkdtempSync(join(tmpdir(), 'badgecraft-collision-'))
  try {
    const svg = readFileSync('test/fixtures/star.svg')
    for (const name of ['a.svg', 'b.svg']) writeFileSync(join(dir, name), svg)
    linkSync(join(dir, 'b.svg'), join(dir, 'a.badge.png'))

    const result = spawnSync(process.execPath, [resolve('cli/index.mjs'), 'a.svg', 'b.svg', '--force'], {
      cwd: dir, encoding: 'utf8',
    })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('would overwrite another input')
    expect(readFileSync(join(dir, 'b.svg'))).toEqual(svg)
    expect(readdirSync(dir).sort()).toEqual(['a.badge.png', 'a.svg', 'b.svg'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
