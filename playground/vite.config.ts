import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import vue from '@vitejs/plugin-vue'
import { defineConfig, normalizePath } from 'vite'
import { stripGlslComments } from '../scripts/lib/strip-glsl.mjs'

const src = (p: string) => fileURLToPath(new URL(`../src/${p}`, import.meta.url))
const shaderPath = normalizePath(src('render/shaders.ts'))

export default defineConfig({
  base: './',
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [
    react(),
    vue(),
    {
      name: 'strip-glsl-comments',
      apply: 'build',
      enforce: 'pre',
      transform(code, id) {
        if (id === shaderPath) return { code: stripGlslComments(code), map: null }
      },
    },
  ],
  resolve: {
    alias: [
      { find: /^badgecraft\/react$/, replacement: src('react/index.tsx') },
      { find: /^badgecraft\/vue$/, replacement: src('vue/index.ts') },
      { find: /^badgecraft\/element$/, replacement: src('element/index.ts') },
      { find: /^badgecraft$/, replacement: src('index.ts') },
    ],
  },
  build: {
    outDir: fileURLToPath(new URL('../dist/studio', import.meta.url)),
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        index: fileURLToPath(new URL('index.html', import.meta.url)),
        react: fileURLToPath(new URL('react.html', import.meta.url)),
        vue: fileURLToPath(new URL('vue.html', import.meta.url)),
        element: fileURLToPath(new URL('element.html', import.meta.url)),
        studio: fileURLToPath(new URL('studio.html', import.meta.url)),
      },
    },
  },
  server: { port: 5199, strictPort: true },
})
