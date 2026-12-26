import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'

// Scripts are JavaScript tooling, not browser library declaration exports.
const { createBaseline, verifyBaseline, assertFreshReport, assertStableSource, sourceHash } = await import(new URL('../scripts/lib/performance-baseline.mjs', import.meta.url).href)
const temporary: string[] = []
afterEach(async () => { for (const directory of temporary.splice(0)) await rm(directory, { recursive: true, force: true }) })

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'badgecraft-baseline-test-'))
  temporary.push(root)
  await mkdir(join(root, 'src/bake'), { recursive: true })
  await writeFile(join(root, 'src/bake/worker-code.generated.ts'), 'export default "worker"')
  await writeFile(join(root, 'package.json'), '{"name":"fixture"}')
  return root
}

it('captures generated and uncommitted files and refuses to overwrite a reference', async () => {
  const root = await fixture(), output = join(root, 'artifacts/reference')
  await createBaseline(root, output)
  const manifest = await verifyBaseline(output)
  expect(Object.keys(manifest.files)).toEqual(['package.json', 'src/bake/worker-code.generated.ts'])
  await expect(createBaseline(root, output)).rejects.toMatchObject({ code: 'EEXIST' })
  expect(await readFile(join(output, 'package.json'), 'utf8')).toContain('fixture')
  await expect(assertStableSource(join(root, 'src'), manifest.sourceSha256)).resolves.toBeUndefined()
  await writeFile(join(root, 'src/new.ts'), 'export const changed = true')
  await expect(assertStableSource(join(root, 'src'), manifest.sourceSha256)).rejects.toThrow('Source changed')
})

it('detects modified, missing and added reference files', async () => {
  const root = await fixture(), output = join(root, 'artifacts/reference')
  await createBaseline(root, output)
  await chmod(join(output, 'package.json'), 0o644)
  await writeFile(join(output, 'package.json'), '{}')
  await expect(verifyBaseline(output)).rejects.toThrow('Baseline file changed')
  await writeFile(join(output, 'package.json'), '{"name":"fixture"}')
  await writeFile(join(output, 'unexpected.txt'), 'extra')
  await expect(verifyBaseline(output)).rejects.toThrow('inventory changed')
  await rm(join(output, 'unexpected.txt'))
  await rm(join(output, 'package.json'))
  await expect(verifyBaseline(output)).rejects.toThrow('inventory changed')
})

it('protects source directories and existing measurement reports', async () => {
  const root = await fixture()
  await expect(createBaseline(root, join(root, 'src/snapshot'))).rejects.toThrow('outside captured')
  await assertFreshReport(root)
  await writeFile(join(root, 'report.json'), '{}')
  await expect(assertFreshReport(root)).rejects.toThrow('already exists')
})

it('fingerprints actual legacy overrides and detects drift in mixed source', async () => {
  const root = await fixture(), source = join(root, 'src')
  await writeFile(join(root, 'legacy.ts'), 'export default "old worker"')
  const overrides = new Map([['bake/worker-code.generated.ts', join(root, 'legacy.ts')]])
  const current = await sourceHash(source)
  const mixed = await sourceHash(source, overrides)
  expect(mixed).not.toBe(current)
  await assertStableSource(source, mixed, overrides)
  await writeFile(join(root, 'legacy.ts'), 'export default "modified override"')
  await expect(assertStableSource(source, mixed, overrides)).rejects.toThrow('Source changed')
  expect(await sourceHash(source)).toBe(current)
})

it('rejects top-level and nested symlinks instead of capturing external files', async () => {
  const root = await fixture()
  await symlink(join(root, 'package.json'), join(root, 'AGENTS.md'))
  await expect(createBaseline(root, join(root, 'artifacts/reference'))).rejects.toThrow('cannot contain symlinks')
  await rm(join(root, 'AGENTS.md'))
  await symlink(join(root, 'package.json'), join(root, 'src/external.ts'))
  await expect(createBaseline(root, join(root, 'artifacts/reference'))).rejects.toThrow('cannot contain symlinks')
})
