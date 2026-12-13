// Validate maintained documentation and public examples without a browser.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (name) => readFileSync(path.join(root, name), 'utf8')
const pkg = JSON.parse(read('package.json'))
const guides = ['README.md', 'AGENTS.md', 'CHANGELOG.md', ...readdirSync(path.join(root, 'docs')).filter((name) => name.endsWith('.md')).map((name) => `docs/${name}`)]
const withoutCode = (text) => text.replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, '')
const headings = (text) => new Set([...withoutCode(text).matchAll(/^#{1,6}\s+(.+)$/gm)].map(([, title]) => title.toLowerCase().replace(/[^\p{L}\p{N}_\s-]/gu, '').replace(/ /g, '-')))

let links = 0
for (const name of guides) {
  const text = withoutCode(read(name))
  for (const [, href] of text.matchAll(/\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) continue
    const [target, fragment] = href.split('#')
    const resolved = path.resolve(root, path.dirname(name), decodeURIComponent(target || path.basename(name)))
    assert.ok(existsSync(resolved), `${name}: missing local link ${href}`)
    if (fragment && resolved.endsWith('.md')) {
      assert.ok(headings(readFileSync(resolved, 'utf8')).has(decodeURIComponent(fragment)), `${name}: missing heading ${href}`)
    }
    links++
  }
}

for (const entry of ['.', './react', './vue', './element', './node']) {
  assert.ok(pkg.exports[entry], `Missing documented package entry ${entry}`)
}
for (const command of ['verify', 'verify:browser', 'verify:all', 'test:docs', 'perf:baseline', 'perf:bake', 'perf:profile', 'test:quality']) {
  assert.ok(pkg.scripts[command], `Missing documented script ${command}`)
}

const pack = JSON.parse(execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', '--dry-run', '--ignore-scripts', '--json'], {
  cwd: root, encoding: 'utf8', ...(process.platform === 'win32' ? { shell: true } : {}),
}))
const files = new Set(pack[0].files.map(({ path: name }) => name))
const packagedDocs = [
  'AGENTS.md', 'docs/api.md', 'docs/development.md', 'docs/examples.tsx',
  'docs/cli.md', 'docs/performance.md', 'docs/render-quality.md', 'docs/releasing.md',
  'docs/usage.md', 'docs/badge-showcase.png', 'playground/public/enamel.png',
]
for (const name of packagedDocs) {
  assert.ok(files.has(name), `Documentation is missing from npm pack: ${name}`)
}

assert.ok(existsSync(path.join(root, 'dist/index.d.ts')), 'Build first: pnpm build (Node declarations reference dist)')
const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile)
assert.equal(config.error, undefined, 'Cannot read tsconfig.json')
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root)
const program = ts.createProgram([path.join(root, 'docs/examples.tsx')], {
  ...parsed.options, noEmit: true, declaration: false,
  paths: { ...parsed.options.paths, 'badgecraft/node': [path.join(root, 'cli/render.d.ts')] },
})
const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)]
if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => root, getCanonicalFileName: (name) => name, getNewLine: () => '\n',
  }))
  process.exitCode = 1
} else {
  console.log(`✓ ${guides.length} Markdown guides, ${links} local links, packaged docs, and public TypeScript examples`)
}
