import { createServer } from 'node:http'
import { readFile, realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve, sep, extname } from 'node:path'
import { parseArgs } from 'node:util'
import { spawn } from 'node:child_process'

const directory = fileURLToPath(new URL('../dist/studio/', import.meta.url))
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.hdr': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' }

// Serve only the installed app. Artwork is read inside the browser, never by this server.
export async function startStudio({ port = 5199 } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Studio port must be an integer from 0 to 65535.')
  const root = await realpath(directory)
  await readFile(resolve(root, 'studio.html'))
  const server = createServer(async (req, res) => {
    const address = server.address()
    const allowedHosts = [`127.0.0.1:${address.port}`, `localhost:${address.port}`]
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    if (!allowedHosts.includes(req.headers.host)) { res.writeHead(403).end('Forbidden'); return }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return }
    try {
      const path = decodeURIComponent((req.url ?? '/').split('?')[0])
      if (!path.startsWith('/') || /[\\\0]/.test(path) || path.split('/').includes('..')) {
        res.writeHead(400).end('Invalid path'); return
      }
      const file = resolve(root, `.${path === '/' ? '/studio.html' : path}`)
      if (!file.startsWith(root + sep) || !types[extname(file)]) { res.writeHead(404).end('Not found'); return }
      const actual = await realpath(file)
      if (!actual.startsWith(root + sep)) { res.writeHead(404).end('Not found'); return }
      const data = await readFile(actual)
      res.writeHead(200, { 'Content-Type': types[extname(file)], 'Content-Length': data.length })
      res.end(req.method === 'HEAD' ? undefined : data)
    } catch (error) {
      const status = error instanceof URIError ? 400 : ['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code) ? 404 : 500
      res.writeHead(status).end(status === 500 ? 'Unable to read Studio asset' : 'Not found')
    }
  })
  await new Promise((accept, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => { server.off('error', reject); accept() })
  })
  return { server, url: `http://127.0.0.1:${server.address().port}` }
}

async function openChrome(url) {
  const command = process.platform === 'darwin' ? 'open' : process.env.BADGECRAFT_CHROME_PATH || process.env.METALLIC_BADGE_CHROME_PATH || (process.platform === 'win32' ? `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe` : 'google-chrome')
  const args = process.platform === 'darwin' ? ['-a', 'Google Chrome', url] : [url]
  await new Promise((accept, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    if (process.platform === 'darwin') child.once('exit', (code) => code === 0 ? accept() : reject(new Error('Google Chrome could not be opened.')))
    else child.once('spawn', () => { child.unref(); accept() })
  })
}

export async function runStudio(argv) {
  const { values } = parseArgs({ args: argv, options: {
    port: { type: 'string', short: 'p' }, open: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } })
  if (values.help) {
    process.stdout.write(`badgecraft studio — upload, customize, export, and copy embed code

Usage: badgecraft studio [options]
  -p, --port <number>  Local port (default: 5199; 0 chooses an available port)
      --open           Open Google Chrome
  -h, --help           Show help

Runs entirely on this computer. Artwork stays in your browser.
Requires Node.js 22+ and a browser with WebGL2. No checkout or build tools needed.
Press Ctrl+C to stop the server.
`)
    return
  }
  if (values.port !== undefined && !/^\d+$/.test(values.port)) throw new Error('--port must be an integer from 0 to 65535.')
  let app
  try { app = await startStudio(values.port === undefined ? {} : { port: Number(values.port) }) }
  catch (error) {
    if (error.code !== 'EADDRINUSE') throw error
    if (values.port !== undefined) throw new Error(`Port ${values.port} is in use. Choose another --port, or use --port 0.`)
    app = await startStudio({ port: 0 })
  }
  process.stdout.write(`Badgecraft Studio: ${app.url}/\nPress Ctrl+C to stop.\n`)
  const stop = () => {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    app.server.close()
    app.server.closeAllConnections()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  if (values.open) {
    try { await openChrome(`${app.url}/`) }
    catch { process.stderr.write(`Could not open Google Chrome. Open ${app.url}/ in your browser.\n`) }
  }
}
