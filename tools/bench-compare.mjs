import { build } from 'vite'
import { mkdtemp, open, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browserTest } from './browser.mjs'
import { execFile } from 'node:child_process'
import assert from 'node:assert/strict'
const n = Number(process.argv[2] || 10000)
assert.ok(Number.isInteger(n) && n >= 10000 && n <= 10000000)
const width = Number(process.argv[4] || 100)
assert.ok(Number.isInteger(width) && width >= 16 && width * n <= 1e9)
const stride = Number(process.argv[3] || 1000)
assert.ok(Number.isInteger(stride) && stride >= 1)
await build({
  root: 'tools',
  logLevel: 'error',
  build: {
    outDir: '../.tmp',
    emptyOutDir: true,
    rollupOptions: { input: [resolve('tools/index.html'), resolve('tools/compare.html')] },
  },
  worker: { format: 'es' },
})
const dir = await mkdtemp(join(tmpdir(), 'compare-'))
try {
  const files = []
  for (let j = 0; j < 2; j++) {
    const file = join(dir, j + '.csv'),
      f = await open(file, 'wx')
    files.push(file)
    await f.writeFile('ID,Price,Memo\n')
    for (let k = 0; k < n; k += 10000) {
      let chunk = ''
      for (let i = k; i < Math.min(n, k + 10000); i++) {
        const id = i === 1 ? 0 : i === 2 && j ? n : i
        chunk +=
          String(id).padStart(10, '0') +
          ',' +
          (j && i % stride === 0 ? 1 : 0) +
          ',' +
          'x'.repeat(width - 14) +
          '\n'
      }
      await f.writeFile(chunk)
    }
    await f.close()
  }
  await browserTest('.tmp', async (p) => {
    await p.goto(new URL('/compare.html', p.url()).href)
    await p.locator('input').setInputFiles(files)
    p.on('console', (m) => {
      if (m.type() === 'log') console.log(m.text())
    })
    const session = await p.context().browser().newBrowserCDPSession()
    let peak = 0
    const timer = setInterval(async () => {
      const { processInfo } = await session
        .send('SystemInfo.getProcessInfo')
        .catch(() => ({ processInfo: [] }))
      if (processInfo.length)
        execFile('ps', ['-o', 'rss=', '-p', processInfo.map((p) => p.id).join(',')], (err, out) => {
          if (!err) peak = Math.max(peak, ...out.trim().split(/\s+/).map(Number))
        })
    }, 2000)
    try {
      const result = await p.evaluate(() => window.trial())
      console.log(result, { peakProcessKiB: peak })
      const changed = Math.floor((n - 1) / stride) - Math.floor(2 / stride)
      assert.deepEqual(result.metrics, [changed, 1, 1, n - 3 - changed, 4])
      assert.equal(result.lines, 2 * changed + 3)
      assert.equal(result.count, changed + 2)
    } finally {
      clearInterval(timer)
    }
  })
} finally {
  await rm(dir, { recursive: true, force: true })
}
