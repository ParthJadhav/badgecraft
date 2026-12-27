import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    // Studio sources import the package by name; test them against src, not a build.
    alias: [
      { find: /^badgecraft$/, replacement: fileURLToPath(new URL('src/index.ts', import.meta.url)) },
      { find: /^badgecraft\/react$/, replacement: fileURLToPath(new URL('src/react/index.tsx', import.meta.url)) },
    ],
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
})
