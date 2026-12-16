import { browserTest } from './browser.mjs'
import assert from 'node:assert/strict'
const file = (name, csv) => ({ name, buffer: Buffer.from(csv), mimeType: 'text/csv' })
await browserTest('dist', async (p) => {
  p.setDefaultTimeout(7000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const click = (name) => p.getByRole('button', { name, exact: true }).first().click()
  const before = file(
    'old.csv',
    'ID,Name,Price,Time,Size\n001,Desk,10,11,2\n2,Lamp,8,7,2\n3,A,3,7,2\n4,B,5,8,2\n4,C,1,8,2\n,Null,1,0,2',
  )
  const after = file(
    'new.csv',
    'Time,Price,Name,id,New\n12,8,Light,2,3\n12,11,Table,001,4\n1,4,B,4,2\n2,12,New,5,1',
  )
  try {
    await p.evaluate(() => {
      window.showSaveFilePicker = async ({ suggestedName }) =>
        (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true })
    })
    const exportRows = async (label, name) => {
      await click(label)
      await p.locator('[role=status]').waitFor({ state: 'hidden' })
      const text = await p.evaluate(
        async (n) =>
          (await (await (await navigator.storage.getDirectory()).getFileHandle(n)).getFile()).text(),
        name,
      )
      return text.trim().split('\r\n')
    }
    await click('Compare CSVs')
    await click('Run')
    await p.getByLabel('Upload Before').setInputFiles(before)
    await p.getByText('6 rows · 5 columns').waitFor()
    await p.getByLabel('Upload After').setInputFiles(after)
    await click('+ ID')
    await click('Continue →')
    const role = (name, label) =>
      p.getByRole('group', { name, exact: true }).getByRole('button', { name: label }).click()
    await role('Time', 'Hide')
    await role('Name', 'Context')
    if (process.env.WORKFLOW_SCREENSHOTS) await p.screenshot({ path: '/tmp/compare-setup.png' })
    await click('Compare files')
    await p.locator('.grouped tbody').waitFor()
    assert.deepEqual(await p.locator('.wf-metrics strong').allTextContents(), ['1', '1', '1', '1', '4'])
    assert.equal(await p.locator('.grouped td[data-tone]').count(), 2)
    if (process.env.WORKFLOW_SCREENSHOTS) await p.screenshot({ path: '/tmp/compare-results.png' })
    await click('Price 1')
    await p.getByText('1 matching record', { exact: true }).waitFor()
    assert.equal(await p.locator('.grouped tbody tr').count(), 2)
    assert.equal((await exportRows('Download Changes CSV', 'Changes.csv')).length, 5)
    assert.deepEqual(await exportRows('Download filtered CSV', 'Changes.csv'), [
      'Change,ID,Name,Price,Changed columns',
      'Before,001,Desk,10,Price',
      'After,001,Table,11,Price',
    ])
    await click('Clear filters')
    await p.getByPlaceholder('Search records').fill('Table')
    await p.getByText('1 matching record', { exact: true }).waitFor()
    assert.equal(await p.locator('.grouped tbody tr').count(), 2)
    await click('Needs Review (4)')
    await p.getByText('Blank key', { exact: true }).waitFor()
    assert.equal((await exportRows('Download Needs Review CSV', 'Needs Review.csv')).length, 5)
    await p.reload()
    await p.getByText('Blank key', { exact: true }).waitFor()
    await p.getByText(/Change inputs/).click()
    await click('Continue →')
    assert.equal(
      await p.getByRole('group', { name: 'Time' }).getByText('Hide').getAttribute('aria-pressed'),
      'true',
    )
    await click('Use After as next Before')
    assert.equal(await p.getByLabel('Before source').locator('option:checked').innerText(), 'new.csv')
    await click('Workbook')
    await p.locator('input[type=file]').first().setInputFiles(before)
    await p.getByLabel('Filter rows', { exact: true }).fill('Desk')
    await click('Actions')
    await click('Compare with…')
    await p.getByText('1 row · 5 columns').waitFor()
    await p.getByLabel('Upload After').setInputFiles(before)
    await click('Apply Before filters to After')
    await p.getByText('Different filter scopes', { exact: false }).waitFor({ state: 'hidden' })
    assert.equal(await p.getByText('1 row · 5 columns').count(), 2)
    assert.deepEqual(errors, [])
    console.log('Comparison smoke passed')
  } catch (e) {
    console.log((await p.locator('body').innerText()).slice(-1300))
    throw e
  }
})
