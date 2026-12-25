// Verify only what npm consumers receive, in an isolated project with no dev tools.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { checkEmbeds } from './embed-check.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const temp = mkdtempSync(join(tmpdir(), 'badgecraft-package-'))
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const run = (command, args, cwd = temp) => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 180000, ...(process.platform === 'win32' && command.endsWith('.cmd') ? { shell: true } : {}) })
try {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  // Build is already verified by test:package; prepack itself is checked separately.
  const [packed] = JSON.parse(run(npm, ['pack', '--ignore-scripts', '--json', '--pack-destination', temp], root))
  const paths = packed.files.map((file) => file.path)
  for (const path of ['dist/index.js', 'dist/index.cjs', 'dist/index.d.ts', 'dist/index.d.cts', 'dist/cli-browser.js', 'cli/index.mjs', 'cli/render.mjs', 'cli/render.d.ts', 'cli/studio.mjs', 'dist/studio/studio.html', 'dist/studio/index.html', 'dist/studio/logos/google.svg', 'LICENSE', 'README.md']) assert.ok(paths.includes(path), `${path} is shipped`)
  for (const path of ['AGENTS.md', 'docs/api.md', 'docs/development.md', 'docs/examples.tsx', 'docs/releasing.md']) {
    assert.ok(paths.includes(path), `agent and API documentation is shipped: ${path}`)
  }
  for (const path of paths) assert.ok(!/^(src|test|scripts|playground|artifacts|\.github)\//.test(path), `no private development file: ${path}`)
  assert.ok(!paths.includes('docs/product-opportunities.md'), 'internal roadmap is excluded')
  assert.ok(!paths.includes('docs/gallery.jpg'), 'unreferenced gallery image is excluded')
  // Windows has no POSIX executable bits; npm creates a .cmd shim there.
  if (process.platform !== 'win32') assert.equal(packed.files.find((file) => file.path === 'cli/index.mjs').mode & 0o111, 0o111, 'CLI is executable')
  assert.match(readFileSync(join(root, 'cli/index.mjs'), 'utf8'), /^#!\/usr\/bin\/env node\r?\n/, 'CLI has a portable shebang')
  writeFileSync(join(temp, 'package.json'), JSON.stringify({ name: 'badgecraft-consumer', private: true, type: 'module' }))
  run(npm, ['install', '--ignore-scripts', '--omit=peer', '--no-audit', '--no-fund', join(temp, packed.filename)])
  writeFileSync(join(temp, 'core.mjs'), `import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Badgecraft, isSupported } from 'badgecraft';
import 'badgecraft/element';
import { renderBadge } from 'badgecraft/node';
const require = createRequire(import.meta.url);
assert.equal(typeof Badgecraft, 'function');
assert.equal(isSupported(), false);
assert.equal(typeof require('badgecraft').createBadge, 'function');
require('badgecraft/element');
assert.equal(typeof renderBadge, 'function');
assert.throws(() => require.resolve('react'));
assert.throws(() => require.resolve('vue'));
`)
  run(process.execPath, ['core.mjs'])
  run(npm, ['exec', '--offline', '--', 'badgecraft', '--help'])
  assert.match(run(npm, ['exec', '--offline', '--', 'badgecraft', 'studio', '--help']), /No checkout or build tools needed/)
  const installed = join(temp, 'node_modules/badgecraft')
  const { startStudio } = await import(pathToFileURL(join(installed, 'cli/studio.mjs')).href)
  const studio = await startStudio({ port: 0 })
  try {
    const html = await (await fetch(studio.url)).text()
    assert.match(html, /<title>Badge Studio/)
    const script = html.match(/src="([^"]+\.js)"/)[1]
    assert.equal((await fetch(new URL(script, studio.url))).status, 200)
  } finally { studio.server.closeAllConnections(); await new Promise((done) => studio.server.close(done)) }
  await checkEmbeds(installed)
  const fixture = join(temp, 'star.svg')
  copyFileSync(join(root, 'test/fixtures/star.svg'), fixture)
  run(npm, ['exec', '--offline', '--', 'badgecraft', fixture, '--size', '128', '-o', 'star.png'])
  const png = readFileSync(join(temp, 'star.png'))
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(png.readUInt32BE(16), 128)
  console.log('✓ Clean npm install without React/Vue, ESM/CJS/Node exports, installed CLI render')
  run(npm, ['install', '--ignore-scripts', '--no-audit', '--no-fund', `react@${pkg.devDependencies.react.replace('^', '')}`, `react-dom@${pkg.devDependencies['react-dom'].replace('^', '')}`, `vue@${pkg.devDependencies.vue.replace('^', '')}`, `@types/react@${pkg.devDependencies['@types/react'].replace('^', '')}`, `@types/node@${pkg.devDependencies['@types/node'].replace('^', '')}`])
  copyFileSync(join(root, 'scripts/package-check.mjs'), join(temp, 'ssr.mjs'))
  console.log(run(process.execPath, ['ssr.mjs']).trim())
  writeFileSync(join(temp, 'consumer.mts'), `import { createBadge, type BadgeOptions } from 'badgecraft';
import { Badgecraft as ReactBadge } from 'badgecraft/react';
import { Badgecraft as VueBadge } from 'badgecraft/vue';
import 'badgecraft/element';
import { renderBadge, type RenderOptions } from 'badgecraft/node';
const options: BadgeOptions = { svg: '<svg/>', metal: 'gold' };
const renderOptions: RenderOptions = { size: 512, format: 'png', metal: 'silver' };
void [createBadge, ReactBadge, VueBadge, options, renderBadge('<svg/>', renderOptions)];
`)
  writeFileSync(join(temp, 'consumer.cts'), `import { createBadge, type BadgeOptions } from 'badgecraft';
import { Badgecraft as ReactBadge } from 'badgecraft/react';
import { Badgecraft as VueBadge } from 'badgecraft/vue';
import 'badgecraft/element';
const options: BadgeOptions = { svg: '<svg/>', metal: 'gold' };
void [createBadge, ReactBadge, VueBadge, options];
`)
  const tsc = join(root, 'node_modules/typescript/bin/tsc')
  run(process.execPath, [tsc, '--noEmit', '--strict', '--skipLibCheck', '--module', 'NodeNext', '--target', 'ES2022', 'consumer.mts', 'consumer.cts'])
  run(process.execPath, [tsc, '--noEmit', '--strict', '--skipLibCheck', '--module', 'ESNext', '--moduleResolution', 'Bundler', '--target', 'ES2022', 'consumer.mts'])
  // The maintained examples must also work against installed declarations,
  // independently of repository aliases that resolve browser imports to src.
  copyFileSync(join(installed, 'docs/examples.tsx'), join(temp, 'examples.tsx'))
  for (const resolution of [['--module', 'NodeNext'], ['--module', 'ESNext', '--moduleResolution', 'Bundler']]) {
    run(process.execPath, [tsc, '--noEmit', '--strict', '--skipLibCheck', '--target', 'ES2022', '--jsx', 'react-jsx', ...resolution, 'examples.tsx'])
  }
  console.log('✓ Published TypeScript declarations under NodeNext (ESM/CJS) and Bundler resolution')
  const artifacts = resolve(root, 'artifacts/release')
  mkdirSync(artifacts, { recursive: true })
  copyFileSync(join(temp, packed.filename), join(artifacts, packed.filename))
  writeFileSync(join(artifacts, 'pack-manifest.json'), JSON.stringify(packed, null, 2) + '\n')
  console.log(`✓ Release tarball: artifacts/release/${packed.filename} (${Math.round(packed.size / 1024)} KiB)`)
} finally {
  rmSync(temp, { recursive: true, force: true })
}
