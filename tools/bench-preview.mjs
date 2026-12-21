import { browserTest, clickControl } from './browser.mjs'
import { fixture } from './fixtures.mjs'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir, cpus, platform, arch } from 'node:os'
import { join } from 'node:path'
const dir = await mkdtemp(join(tmpdir(), 'preview-'))
console.log({ platform: platform(), arch: arch(), cpu: cpus()[0]?.model })
try {
  const csv = join(dir, 'rows.csv'),
    xlsx = join(dir, 'book.xlsx')
  await writeFile(csv, 'key,value\n' + ('Nick,' + 'x'.repeat(94) + '\n').repeat(999999))
  await writeFile(xlsx, fixture('xlsx', true, 56000))
  for (const kind of process.argv.slice(2).length ? process.argv.slice(2) : ['csv', 'pair', 'xlsx']) {
    await browserTest('dist', async (p) => {
      await p.getByText('Available offline').waitFor()
      const pair = kind === 'pair'
      if (pair) await clickControl(p, 'Compare CSVs')
      const input = pair ? '.csv-slot input[type=file]' : '#files'
      await p.locator(input).first().waitFor({ state: 'attached' })
      await p.evaluate(() => {
        const el = document.createElement('input')
        el.type = 'file'
        el.id = 'fixture'
        el.hidden = true
        document.body.append(el)
      })
      await p.locator('#fixture').setInputFiles(kind === 'xlsx' ? xlsx : csv)
      console.log(
        kind,
        await p.evaluate(
          async ({ input, kind }) => {
            const file = document.querySelector('#fixture').files[0]
            const inputs = [...document.querySelectorAll(input)]
            const start = performance.now()
            for (const el of inputs) {
              const data = new DataTransfer()
              data.items.add(file)
              el.files = data.files
              el.dispatchEvent(new Event('change', { bubbles: true }))
            }
            const timings = Array(inputs.length).fill(null)
            while (performance.now() - start < 60000) {
              await new Promise(requestAnimationFrame)
              const cells = inputs.map((_, i) =>
                document.querySelector(
                  kind === 'xlsx'
                    ? '[data-cell="A2"]'
                    : (kind === 'pair' ? '.pane-' + i + ' ' : '') +
                        '.grid tbody tr:first-child td[data-range-col="0"]',
                ),
              )
              cells.forEach((cell, i) => {
                if (cell?.textContent === 'Nick' && cell.getClientRects().length)
                  timings[i] ??= Math.round(performance.now() - start)
              })
              if (
                timings.every((t) => t !== null) &&
                !document.querySelector('[role=status], [data-loading], .formula-row small') &&
                !document.querySelector('.row-count')?.textContent.includes('Loading')
              )
                return {
                  bytes: file.size,
                  firstRowsMs: timings,
                  loadedMs: Math.round(performance.now() - start),
                  browser: navigator.userAgent,
                }
              if (document.querySelector('[role=alert]'))
                throw Error(document.querySelector('[role=alert]').textContent)
            }
            throw Error('Timed out waiting for ' + kind + ' to finish loading')
          },
          { input, kind },
        ),
      )
    })
  }
} finally {
  await rm(dir, { recursive: true, force: true })
}
