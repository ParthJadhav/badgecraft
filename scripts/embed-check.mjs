// Load the installed ESM files as a plain website would, without Vite or a bundler.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

export async function checkEmbeds(packageRoot) {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('http://embed.test/**', async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === '/') return route.fulfill({ contentType: 'text/html', body: `
        <div id="vanilla" style="width:200px;height:200px"></div>
        <metallic-badge id="element" style="width:200px;height:200px" alt="Star"></metallic-badge>
        <script type="module">
          import { createBadge } from './dist/index.js';
          import './dist/element.js';
          const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M50 5 95 90H5z"/></svg>';
          const element = document.querySelector('#element');
          const ready = new Promise((resolve, reject) => {
            element.addEventListener('ready', resolve, { once: true });
            element.addEventListener('error', reject, { once: true });
          });
          element.options = { svg, metal: 'silver', idle: 'none' };
          window.badge = createBadge(document.querySelector('#vanilla'), { svg, metal: 'gold', idle: 'none' });
          await Promise.all([window.badge.ready, ready]);
          window.__ready = true;
        </script>` })
      if (!/^\/dist\/[\w.-]+\.js$/.test(path)) return route.abort()
      return route.fulfill({ contentType: 'text/javascript', body: await readFile(join(packageRoot, path.slice(1))) })
    })
    await page.goto('http://embed.test/')
    await page.waitForFunction(() => window.__ready)
    for (const selector of ['#vanilla canvas', '#element canvas']) {
      assert.ok(await page.locator(selector).evaluate((canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 200)), `${selector} renders visible artwork`)
    }
    await page.evaluate(async () => { await window.badge.update({ metal: 'copper' }); await window.badge.ready; window.badge.destroy() })
    assert.equal(await page.locator('#vanilla canvas').count(), 0)
    assert.deepEqual(errors, [])
    console.log('✓ Plain HTML Web Component and vanilla ESM imports render without a bundler')
  } finally { await browser.close() }
}
