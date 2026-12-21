import { browserTest, clickControl } from './browser.mjs'
import { fixture } from './fixtures.mjs'
import assert from 'node:assert/strict'

// Hold only the final worker responses so assertions do not depend on import speed.
await browserTest('dist', async (p) => {
  p.setDefaultTimeout(10000)
  await p.getByText('Available offline').waitFor()
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text
        },
      },
    })
    const post = Worker.prototype.postMessage
    window.finish = {}
    Worker.prototype.postMessage = function (message, ...args) {
      if (message.file && ['import', 'scratch'].includes(message.action)) {
        const receive = this.onmessage
        this.onmessage = (e) => {
          if (e.data.result) window.finish[message.file.name] = () => receive(e)
          else receive(e)
        }
      }
      return post.call(this, message, ...args)
    }
  })
  const file = (name, key) => ({
    name,
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'key,text\n' + Array.from({ length: 5000 }, (_, i) => i + ',"' + key + '\nvalue"\n').join(''),
    ),
  })
  const release = async (name) => {
    await p.waitForFunction((n) => !!window.finish[n], name)
    await p.evaluate((n) => window.finish[n](), name)
  }
  await p.locator('#files').setInputFiles(file('first.csv', 'hello'))
  await p.getByText('Loading: 5,000 rows').waitFor()
  assert.equal(await p.locator('tbody tr').count(), 100)
  const cell = p.locator('[data-range-row="44"][data-range-col="1"]')
  await cell.click()
  await p.keyboard.press('Meta+c')
  await p.waitForFunction(() => window.copied === '"hello\nvalue"')
  const top = await p.locator('.grid').evaluate((el) => el.scrollTop)
  await release('first.csv')
  await p.getByText('5,000 rows', { exact: true }).waitFor()
  assert.equal(await p.locator('.grid').evaluate((el) => el.scrollTop), top)
  assert.equal(await cell.getAttribute('aria-selected'), 'true')
  const broken = {
    name: 'bad.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('a,b\n' + 'x,y\n'.repeat(150) + 'bad\n'),
  }
  await p.locator('#files').setInputFiles(broken)
  const alert = p.getByRole('alert')
  await alert.filter({ hasText: 'Unexpected column count' }).waitFor()
  assert.equal(await p.locator('tbody tr').count(), 100)
  await alert.getByRole('button', { name: 'Retry' }).click()
  await alert.getByRole('button', { name: 'Close' }).click()
  await p.getByText('5,000 rows', { exact: true }).waitFor()
  await clickControl(p, 'Compare CSVs')
  const left = p.getByLabel('Upload first table')
  const right = p.getByLabel('Upload second table')
  await left.setInputFiles(broken)
  await right.setInputFiles(file('success.csv', 'right'))
  await release('success.csv')
  await alert.filter({ hasText: 'Unexpected column count' }).waitFor()
  await p.locator('.pane-1 .match-column').waitFor()
  assert.equal(await p.locator('.pane-0 tbody tr').count(), 100)
  await alert.getByRole('button', { name: 'Close' }).click()
  await clickControl(p, 'Close second table')
  for (const first of [0, 1]) {
    const names = ['left' + first + '.csv', 'right' + first + '.csv']
    await left.setInputFiles(file(names[0], 'left'))
    await right.setInputFiles(file(names[1], 'right'))
    await p.waitForFunction(() => document.querySelectorAll('.scratch-pane [data-loading]').length === 2)
    await release(names[first])
    await p.locator('.pane-' + first + ' .match-column').waitFor()
    assert.equal(await p.locator('td[data-status]').count(), 0)
    await release(names[1 - first])
    await p.locator('.pane-0 td[data-status=different]').first().waitFor()
    if (!first) {
      await clickControl(p, 'Close first table')
      await clickControl(p, 'Close second table')
    }
  }
  await p.reload()
  await p.locator('.pane-1 td[data-status=different]').first().waitFor()
})

await browserTest('dist', async (p) => {
  p.setDefaultTimeout(10000)
  await p.getByText('Available offline').waitFor()
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text
        },
      },
    })
    const post = Worker.prototype.postMessage
    window.scans = []
    Worker.prototype.postMessage = function (message, ...args) {
      if (message.action === 'load') window.scans.push([message.i, message.rows])
      return post.call(this, message, ...args)
    }
  })
  await p.locator('#files').setInputFiles({
    name: 'large.xlsx',
    buffer: Buffer.from(fixture('xlsx', true)),
    mimeType: 'application/octet-stream',
  })
  const cell = p.locator('[data-cell="A2"]')
  await p.waitForFunction(() => document.querySelector('[data-cell="A2"]')?.textContent === 'Nick')
  await cell.click()
  await p.keyboard.press('Meta+c')
  await p.waitForFunction(() => window.copied === 'Nick')
  await p.locator('[data-loading]').waitFor()
  await p.getByTitle('large.xlsx · More').click()
  await p.waitForFunction(() => document.querySelector('[data-cell="A1"]')?.textContent === 'Second')
  await p.waitForFunction(() => window.scans.some(([i, n]) => i === 0 && n >= 60000))
  await p.getByTitle('large.xlsx · People').click()
  await p.getByText('60,002 rows', { exact: true }).waitFor()
  assert.equal(await cell.getAttribute('aria-selected'), 'true')
})
console.log('Fixed previews, recovery, parallel CSV imports and background worksheet loading passed')
