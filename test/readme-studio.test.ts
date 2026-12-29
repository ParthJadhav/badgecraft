import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (name: string) => readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8')
const intro = read('README.md').split(/^## Embed a badge$/m)[0]

describe('README instructions for the local Studio', () => {
  it('shows the command and its requirements before the embed section', () => {
    expect(intro).toMatch(/^```sh\nnpx badgecraft studio --open\n```$/m)
    const section = intro.slice(intro.indexOf('[hosted Studio]'))
    expect(section).toMatch(/runs locally/)
    expect(section).toMatch(/Node\.js 22\+/)
    expect(section).toMatch(/Chrome/)
    expect(section).toMatch(/offline after installation/)
  })

  it('documents an option the CLI supports', () => {
    const cli = fileURLToPath(new URL('../cli/index.mjs', import.meta.url))
    const result = spawnSync(process.execPath, [cli, 'studio', '--help'], { encoding: 'utf8' })
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('--open')
  }, 30_000)
})
