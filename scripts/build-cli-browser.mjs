import { build } from 'esbuild'
import { glslPlugin } from './lib/strip-glsl.mjs'

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/cli-browser.js',
  bundle: true,
  format: 'iife',
  globalName: 'BadgecraftLibrary',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  plugins: [glslPlugin],
  legalComments: 'inline',
})
console.log('CLI browser renderer built')
