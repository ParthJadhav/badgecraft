import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmod, lstat, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { cpus } from 'node:os'

const snapshotPaths = ['src', 'cli', 'playground', 'test', 'scripts', 'docs', 'AGENTS.md', 'README.md', 'CHANGELOG.md', 'LICENSE',
  'package.json', 'pnpm-lock.yaml', 'tsconfig.json', 'tsup.config.ts', 'vitest.config.ts', 'doctor.config.json']

async function filesIn(directory, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = await Promise.all(entries.map(async entry => {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isSymbolicLink()) throw new Error(`Snapshots cannot contain symlinks: ${name}`)
    if (entry.isDirectory()) return filesIn(join(directory, entry.name), name)
    if (entry.isFile()) return [name]
    throw new Error(`Unsupported snapshot file: ${name}`)
  }))
  return files.flat().sort()
}

/** Compatible with the source hashes in the Chrome profiling reports. */
export async function sourceHash(directory, overrides = new Map()) {
  const hash = createHash('sha256')
  const names = await filesIn(directory)
  const contents = await Promise.all(names.map(name => readFile(overrides.get(name) ?? join(directory, name))))
  names.forEach((name, index) => hash.update(name).update(contents[index]))
  return hash.digest('hex')
}

export async function fileHashes(root, paths) {
  const groups = await Promise.all(paths.map(async name => {
    const info = await lstat(join(root, name)).catch(error => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!info) return []
    if (info.isSymbolicLink()) throw new Error(`Snapshots cannot contain symlinks: ${name}`)
    if (!info.isDirectory() && !info.isFile()) throw new Error(`Unsupported snapshot file: ${name}`)
    const names = info.isDirectory() ? (await filesIn(join(root, name))).map(file => `${name}/${file}`) : [name]
    return Promise.all(names.map(async file => [file, createHash('sha256').update(await readFile(join(root, file))).digest('hex')]))
  }))
  return Object.fromEntries(groups.flat().sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
}

function git(root, args) {
  try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() }
  catch { return null }
}

export async function createBaseline(root, output) {
  root = resolve(root)
  output = resolve(output)
  for (const name of snapshotPaths) {
    const captured = resolve(root, name)
    const location = relative(captured, output)
    if (output === root || !location || (location !== '..' && !location.startsWith('..' + sep) && !isAbsolute(location))) {
      throw new Error('Place the baseline outside captured source directories (for example artifacts/baselines/name).')
    }
  }
  await readFile(join(root, 'src/bake/worker-code.generated.ts'))
  const [before, sourceSha256] = await Promise.all([fileHashes(root, snapshotPaths), sourceHash(join(root, 'src'))])
  await mkdir(dirname(output), { recursive: true })
  // Never overwrite an earlier reference, even if it is incomplete.
  await mkdir(output)
  try {
    const copies = await Promise.allSettled(Object.keys(before).map(async name => {
      await mkdir(dirname(join(output, name)), { recursive: true })
      await writeFile(join(output, name), await readFile(join(root, name)))
    }))
    const failedCopy = copies.find(result => result.status === 'rejected')
    if (failedCopy) throw failedCopy.reason
    const [copied, after] = await Promise.all([fileHashes(output, snapshotPaths), fileHashes(root, snapshotPaths)])
    if (JSON.stringify(before) !== JSON.stringify(after) || JSON.stringify(before) !== JSON.stringify(copied)) {
      throw new Error('Source changed while the baseline was being captured; retry after edits stop.')
    }
    const gitStatus = git(root, ['status', '--porcelain'])
    const manifest = { schemaVersion: 1, createdAt: new Date().toISOString(), sourceSha256,
      gitRevision: git(root, ['rev-parse', 'HEAD']), dirty: gitStatus === null ? null : gitStatus !== '',
      runtime: process.version, platform: process.platform, arch: process.arch, cpu: cpus()[0]?.model,
      files: before }
    await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    await verifyBaseline(output)
  } catch (error) {
    // This directory was exclusively created by this call; existing references
    // never reach this cleanup path.
    await rm(output, { recursive: true, force: true })
    throw error
  }
  // Read-only files protect against accidental edits; hashes also detect
  // replacement or chmod overrides. Measurements never rewrite the manifest.
  await Promise.all([...Object.keys(before), 'manifest.json'].map(name => chmod(join(output, name), 0o444)))
  return output
}

export async function verifyBaseline(directory, { allowLegacy = false } = {}) {
  directory = resolve(directory)
  let manifest
  try { manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8')) }
  catch (error) {
    if (allowLegacy && error.code === 'ENOENT') return null
    throw error
  }
  if (manifest.schemaVersion !== 1 || !manifest.files || !manifest.sourceSha256) throw new Error('Unsupported baseline manifest.')
  const actual = (await filesIn(directory)).filter(name => name !== 'manifest.json')
  const expected = Object.keys(manifest.files).sort()
  for (const name of expected) {
    if (isAbsolute(name) || name.split(/[\\/]/).includes('..')) throw new Error(`Invalid baseline path: ${name}`)
  }
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error('Baseline file inventory changed.')
  const hashes = await Promise.all(expected.map(async name => createHash('sha256').update(await readFile(join(directory, name))).digest('hex')))
  expected.forEach((name, index) => {
    const hash = hashes[index]
    if (hash !== manifest.files[name]) throw new Error(`Baseline file changed: ${name}`)
  })
  if (await sourceHash(join(directory, 'src')) !== manifest.sourceSha256) throw new Error('Baseline source hash changed.')
  return manifest
}

export async function assertFreshReport(directory) {
  try {
    await stat(join(directory, 'report.json'))
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  throw new Error(`A report already exists in ${directory}; use a fresh output directory.`)
}

export async function assertStableSource(directory, expected, overrides) {
  if (await sourceHash(directory, overrides) !== expected) throw new Error(`Source changed during measurement: ${directory}`)
}
