import { build } from 'esbuild'

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/cli-browser.js',
  bundle: true,
  format: 'iife',
  globalName: 'MetallicBadgeLibrary',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  legalComments: 'inline',
})
console.log('CLI browser renderer built')
