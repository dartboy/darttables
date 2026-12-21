import { browserTest, clickControl } from './browser.mjs'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'

// Hold the import response while other workers operate normally. A shared
// worker queue or an accidental redirect will fail this test deterministically.
await browserTest('dist', async (p) => {
  p.setDefaultTimeout(12000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.getByText('Available offline').waitFor()
  await p.evaluate(() => {
    const send = Worker.prototype.postMessage
    window.held = {}
    window.loads = []
    Worker.prototype.postMessage = function (request, ...args) {
      if (request.action === 'load') window.loads.push(request.rows)
      if (request.file && ['open', 'import', 'scratch'].includes(request.action)) {
        const receive = this.onmessage
        this.onmessage = (e) => {
          if (e.data.result && e.data.seq === request.seq) window.held[request.file.name] = () => receive(e)
          else receive(e)
        }
      }
      return send.call(this, request, ...args)
    }
  })
  const click = (name) => clickControl(p, name)
  const file = (name) => ({
    name,
    mimeType: 'text/csv',
    buffer: Buffer.from('id,name\n' + '1,sample\n'.repeat(5000)),
  })
  const wait = (name) => p.waitForFunction((n) => !!window.held[n], name)
  const release = async (name) => {
    await wait(name)
    await p.evaluate((n) => window.held[n](), name)
    await p.getByRole('button', { name: 'Cancel import of ' + name }).waitFor({ state: 'detached' })
  }
  const paste = (text) =>
    p.evaluate((value) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', value)
      document.body.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }),
      )
    }, text)
  await p.locator('#files').setInputFiles([file('slow.csv'), file('batch.csv')])
  await wait('slow.csv')
  await click('Scratchpad')
  await paste('alpha\nbeta\nalpha')
  await click('Deduplicate')
  await p.getByText('2 values', { exact: true }).waitFor()
  await p.getByText('beta', { exact: true }).waitFor()
  const scratch = p.url()
  await release('slow.csv')
  assert.equal(p.url(), scratch)
  await release('batch.csv')
  assert.equal(p.url(), scratch)
  assert.equal(await p.locator('tbody tr').count(), 2)
  await click('Workbook')
  await p.getByText('5,000 rows', { exact: true }).waitFor()
  await p.getByTitle('batch.csv', { exact: true }).waitFor()
  await p.locator('#files').setInputFiles(file('next.csv'))
  await wait('next.csv')
  await click('slow.csv')
  const old = p.url()
  await release('next.csv')
  assert.equal(p.url(), old)
  await click('next.csv')
  await p.locator('#files').setInputFiles(file('cancel.csv'))
  await wait('cancel.csv')
  await click('Compare CSVs')
  await p.getByLabel('Upload first table').setInputFiles(file('left.csv'))
  await wait('left.csv')
  await click('Cancel import of cancel.csv')
  await release('left.csv')
  await p.locator('.pane-0 .match-column').waitFor()
  await click('Workbook')
  await p.locator('#files').setInputFiles({
    name: 'book.xlsx',
    buffer: Buffer.from(fixture('xlsx', true)),
    mimeType: 'application/octet-stream',
  })
  await wait('book.xlsx')
  await click('Scratchpad')
  await p.getByText('beta', { exact: true }).waitFor()
  const current = p.url()
  await release('book.xlsx')
  await p.waitForFunction(() => window.loads.some((n) => n >= 60000))
  assert.equal(p.url(), current)
  await click('Workbook')
  await click('book.xlsx')
  await p.getByText('60,002 rows', { exact: true }).waitFor()
  await click('Tables')
  assert.equal(await p.getByTitle('cancel.csv').count(), 0)
  assert.deepEqual(errors, [])
})
console.log('Scratchpad, document focus, cancellation and background workbook loading passed')
