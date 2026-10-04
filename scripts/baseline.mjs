import { fileURLToPath } from 'node:url'
import { createBaseline, verifyBaseline } from './lib/performance-baseline.mjs'

const [command, directory, ...extra] = process.argv.slice(2)
if (!['create', 'verify'].includes(command) || !directory || extra.length) {
  throw new Error('Usage: pnpm perf:baseline <create|verify> <directory> (build the worker before create).')
}
const root = fileURLToPath(new URL('../', import.meta.url))
if (command === 'create') await createBaseline(root, directory)
const manifest = await verifyBaseline(directory)
console.log(`Verified baseline: ${Object.keys(manifest.files).length} files; source SHA-256 ${manifest.sourceSha256}`)
