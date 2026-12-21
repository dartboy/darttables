import { chromium } from 'playwright-core'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
export function clickControl(scope, name) {
  const options = { name, exact: true }
  return scope
    .getByRole('button', options)
    .or(scope.locator('.pages').getByRole('link', options))
    .first()
    .click()
}

export async function browserTest(root, fn) {
  const dir = resolve(root)
  const server = createServer(async (req, res) => {
    try {
      const path = resolve(dir, '.' + (req.url === '/' ? '/index.html' : req.url))
      if (!path.startsWith(dir + sep)) throw Error()
      const file = await readFile(path)
      if (root === 'dist') {
        const headers = (await readFile('dist/_headers', 'utf8')).split('/sw.js')[0]
        for (const line of headers.trim().split('\n').slice(1)) {
          const [name, value] = line.trim().split(': ')
          res.setHeader(name, value)
        }
      }
      res.setHeader(
        'Content-Type',
        {
          '.js': 'text/javascript',
          '.mjs': 'text/javascript',
          '.html': 'text/html',
          '.css': 'text/css',
          '.wasm': 'application/wasm',
        }[extname(path)] || 'text/plain',
      )
      res.end(file)
    } catch {
      res.writeHead(404)
      res.end()
    }
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  let browser
  try {
    browser = await chromium.launchPersistentContext('', { channel: 'chrome', headless: true })
    const page = await browser.newPage()
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text())
    })
    page.on('pageerror', console.error)
    await page.goto('http://127.0.0.1:' + server.address().port)
    await fn(page)
  } finally {
    await browser?.close()
    server.close()
  }
}
