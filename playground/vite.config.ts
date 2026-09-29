import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const src = (p: string) => fileURLToPath(new URL(`../src/${p}`, import.meta.url))

export default defineConfig({
  base: './',
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react(), vue()],
  resolve: {
    alias: [
      { find: /^metallic-badge\/react$/, replacement: src('react/index.tsx') },
      { find: /^metallic-badge\/vue$/, replacement: src('vue/index.ts') },
      { find: /^metallic-badge\/element$/, replacement: src('element/index.ts') },
      { find: /^metallic-badge$/, replacement: src('index.ts') },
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
