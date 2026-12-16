import { execFile } from 'node:child_process'
import { totalmem } from 'node:os'
import { mkdtemp, rm, statfs, open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { browserTest } from './browser.mjs'
const size = Number(process.argv[2] || 2)
if (!Number.isInteger(size) || size < 1 || size > 1000) throw Error('Supply 1–1000 decimal MB per file')
const { bavail, bsize } = await statfs(tmpdir())
if (bavail * bsize < 5e9 + size * 25e6)
  throw Error('Insufficient free disk for fixtures, databases and scratch space')
const app = process.argv.includes('--app')
if (!app)
  await build({
    root: 'tools',
    logLevel: 'error',
    build: { outDir: '../.tmp', emptyOutDir: true },
    worker: { format: 'es' },
  })
const dir = await mkdtemp(join(tmpdir(), 'tables-'))
try {
  console.log('RAM bytes', totalmem())
  const files = []
  const n = Math.ceil((size * 1e6) / 100)
  for (let j = 0; j < 5; j++) {
    const path = join(dir, 'source' + j + '.csv'),
      f = await open(path, 'wx')
    files.push(path)
    try {
      await f.writeFile('ref,zone,memo\n')
      for (let i = 0; i < n; i += 10000) {
        let chunk = ''
        for (let k = i; k < Math.min(n, i + 10000); k++) {
          const key = j === 0 ? k % Math.floor(n * 0.8) : k + j
          chunk +=
            String(key).padStart(10, '0') +
            ',' +
            (k % 11 ? k % 7 : '') +
            ',' +
            String(k * 17 + j).padEnd(k % 11 ? 87 : 88, 'x') +
            '\n'
        }
        await f.writeFile(chunk)
      }
    } finally {
      await f.close()
    }
  }
  if (app) await (await import('./integration.mjs')).integration(files, n)
  else
    for (const engine of ['sqlite', 'duck']) {
      await browserTest('.tmp', async (page) => {
        await page.locator('input').setInputFiles(files)
        const session = await page.context().browser()?.newBrowserCDPSession()
        console.log(await page.evaluate(() => navigator.storage.estimate()))
        console.log(engine, 'starting', files.length, size, 'MB files')
        let peak = 0
        const timer = setInterval(async () => {
          try {
            const { processInfo } = await session.send('SystemInfo.getProcessInfo')
            execFile('ps', ['-o', 'rss=', '-p', processInfo.map((p) => p.id).join(',')], (err, out) => {
              if (!err)
                peak = Math.max(
                  peak,
                  out
                    .trim()
                    .split(/\s+/)
                    .reduce((sum, v) => sum + Number(v), 0),
                )
            })
          } catch {}
        }, 1000)
        const result = await page
          .evaluate(async (engine) => window.run(engine), engine)
          .catch((e) => ({ error: e.message }))
          .finally(() => clearInterval(timer))
        result.peakChromeRSSKiB = peak || null
        console.log(engine, result)
        if (
          result.error ||
          result.count !== n - 8 ||
          result.lookup !== 2 ||
          !result.rollback ||
          result.page !== 200
        )
          process.exitCode = 1
      })
    }
} finally {
  await rm(dir, { recursive: true, force: true })
}
