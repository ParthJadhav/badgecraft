import { readFileSync, writeFileSync } from 'node:fs'
import { defineConfig } from 'tsup'
import { glslPlugin } from './scripts/lib/strip-glsl.mjs'

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    react: 'src/react/index.tsx',
    vue: 'src/vue/index.ts',
    element: 'src/element/index.ts',
  },
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
  minify: false,
  esbuildPlugins: [glslPlugin],
  treeshake: true,
  splitting: true,
  target: 'es2020',
  external: ['react', 'react/jsx-runtime', 'vue'],
  // Mark the React entry as a client component for React Server Components (Next.js App Router).
  // Prepended on the first line so source maps stay aligned.
  async onSuccess() {
    for (const file of ['dist/react.js', 'dist/react.cjs']) {
      const code = readFileSync(file, 'utf8')
      if (!code.startsWith('"use client"')) writeFileSync(file, `"use client";${code}`)
    }
  },
})
