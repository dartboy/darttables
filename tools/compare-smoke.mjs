import { browserTest, clickControl } from './browser.mjs'
import assert from 'node:assert/strict'

await browserTest('dist', async (p) => {
  p.setDefaultTimeout(8000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const click = (name) => clickControl(p, name)
  await p.locator('.pages').waitFor()
  await p.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const req = indexedDB.open('workspace')
      req.onsuccess = () => resolve(req.result)
    })
    const tx = db.transaction('state', 'readwrite')
    const store = tx.objectStore('state')
    store.put({ '@compare': 'legacy' }, 'modules')
    store.put({ '@compare': { name: 'Compare CSVs' } }, 'catalog')
    store.put(['@compare'], 'pins')
    store.put(['@compare'], 'installed')
    store.put({ '@compare': { before: 'test' } }, 'bindings')
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  })
  await p.reload()
  await click('Custom Workflows')
  assert.equal(await p.locator('.wf-picker').getByText('Compare CSVs').count(), 0)
  assert.equal(await p.locator('.pages').getByText('Compare CSVs').count(), 1)
  await click('Compare CSVs')
  assert.equal(new URL(p.url()).hash, '#/compare-csvs')
  const slots = p.locator('.csv-slot')
  const top = p.locator('.pane-0')
  const bottom = p.locator('.pane-1')
  const changed = top.locator('td[data-status=different]')
  assert.ok((await slots.first().boundingBox()).y < (await slots.last().boundingBox()).y)
  await slots.last().evaluate((node) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'id\titem\n1\tpear\n2\tapricot')
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await bottom.getByText('pear', { exact: true }).waitFor()
  await slots.first().evaluate((node) => {
    const data = new DataTransfer()
    data.items.add(new File(['id,item\n1,apple\n3,peach'], 'before.csv'))
    node.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
  })
  await changed.waitFor()
  assert.equal(await changed.innerText(), 'apple')
  assert.equal(await bottom.locator('td[data-status=missing]').count(), 2)
  await p.reload()
  await changed.waitFor()
  await clickControl(top, 'Table options')
  await click('Open in Workbook')
  await p.locator('h1').filter({ hasText: 'Workbook' }).waitFor()
  await click('Compare CSVs')
  await click('Close second table')
  await slots.locator('select').selectOption({ label: 'before.csv' })
  await bottom.locator('td[data-status=match]').filter({ hasText: 'apple' }).waitFor()
  await click('Undo')
  await slots.waitFor()
  await click('Undo')
  await changed.waitFor()
  await click('Close first table')
  await click('Close second table')
  await p.evaluate(() => {
    window.sawPreview = false
    new MutationObserver(() => {
      if (
        document.querySelector('.pane-0 [data-loading]') &&
        document.querySelectorAll('.pane-0 tbody tr').length === 100
      )
        window.sawPreview = true
    }).observe(document.body, { subtree: true, childList: true })
  })
  await p.getByLabel('Upload first table').setInputFiles({
    name: 'big.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('id,item\n' + '1,apple\n'.repeat(150000)),
  })
  await top.getByText('apple', { exact: true }).first().waitFor()
  assert.equal(await p.evaluate(() => window.sawPreview), true)
  await click('Scratchpad')
  await p.getByText('Paste a table', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
})
