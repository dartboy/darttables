import { browserTest, clickControl } from './browser.mjs'
import { fixture } from './fixtures.mjs'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir, cpus, platform, arch } from 'node:os'
import { join } from 'node:path'
const ratings = process.argv[2]
const imdb = /\.tsv$/i.test(ratings ?? '')
const dir = await mkdtemp(join(tmpdir(), 'preview-'))
console.log({ platform: platform(), arch: arch(), cpu: cpus()[0]?.model })
try {
  const csv = join(dir, 'rows.csv'),
    xlsx = join(dir, 'book.xlsx')
  if (!imdb) {
    await writeFile(csv, 'key,value\n' + ('Nick,' + 'x'.repeat(94) + '\n').repeat(999999))
    await writeFile(xlsx, fixture('xlsx', true, 56000))
  }
  const kinds = imdb ? ['ratings'] : process.argv.length > 2 ? process.argv.slice(2) : ['csv', 'pair', 'xlsx']
  for (const kind of kinds) {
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
      await p.locator('#fixture').setInputFiles(imdb ? ratings : kind === 'xlsx' ? xlsx : csv)
      console.log(
        kind,
        await p.evaluate(
          async ({ input, kind }) => {
            const file = document.querySelector('#fixture').files[0]
            const inputs = [...document.querySelectorAll(input)]
            let expected = ['Nick']
            if (kind === 'ratings') {
              const [header, row] = (await file.slice(0, 4096).text()).split(/\r?\n/)
              if (header !== 'tconst\taverageRating\tnumVotes' || row?.split('\t').length !== 3)
                throw Error('Expected an uncompressed IMDb title.ratings.tsv file')
              expected = row.split('\t')
            }
            const start = performance.now()
            for (const el of inputs) {
              const data = new DataTransfer()
              data.items.add(file)
              el.files = data.files
              el.dispatchEvent(new Event('change', { bubbles: true }))
            }
            let sawPreview = false
            const timings = Array(inputs.length).fill(null)
            while (performance.now() - start < (kind === 'ratings' ? 600000 : 60000)) {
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
                if (timings[i] !== null || !cell?.getClientRects().length) return
                const matches = expected.every((value, col) =>
                  (col === 0 ? cell : cell.parentElement.querySelector('[data-range-col="' + col + '"]'))
                    ?.textContent === value,
                )
                if (matches) timings[i] = Math.round(performance.now() - start)
              })
              if (kind === 'ratings' && timings[0] !== null &&
                  document.querySelector('.row-count[data-loading]'))
                sawPreview = true
              if (
                timings.every((t) => t !== null) &&
                !document.querySelector('[role=status], [data-loading], .formula-row small') &&
                !document.querySelector('.row-count')?.textContent.includes('Loading')
              )
                return {
                  ...(kind === 'ratings' ? { sawPreview } : {}),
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
