// Shared setup for the browser scripts: the playground dev server and Google Chrome.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'

const playground = fileURLToPath(new URL('../../playground', import.meta.url))

/** Chrome flags. `gpu` measures the real GPU; `gpuOrSoftware` also lets machines without one fall back to SwiftShader. */
export const chromeFlags = {
  gpu: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  gpuOrSoftware: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  software: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
}

export const launchChrome = (args = []) => chromium.launch({ channel: 'chrome', args })

/**
 * Serve the playground from source on a free local port, so checks never
 * collide with each other, `pnpm dev`, or `badgecraft studio`.
 */
export async function servePlayground(config = {}) {
  const server = await createServer({
    configFile: `${playground}/vite.config.ts`,
    logLevel: 'error',
    ...config,
    server: { ...config.server, host: '127.0.0.1', port: 0, strictPort: true },
  })
  await server.listen()
  return { server, url: `http://127.0.0.1:${server.httpServer.address().port}` }
}
