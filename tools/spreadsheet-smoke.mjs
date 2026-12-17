import { browserTest, clickControl } from './browser.mjs'
import { openBook } from '../src/book/model.js'
import { convertedWorkbook } from '../src/book/export.js'
import { key } from '../src/book/core.js'
import { fixture } from './fixtures.mjs'
import assert from 'node:assert/strict'
await browserTest('dist', async (p) => {
  p.setDefaultTimeout(5000)
  const click = (name) => clickControl(p, name)
  const cell = (id) => p.locator('[data-cell="' + id + '"]')
  const expect = async (id, text) =>
    p.waitForFunction(
      ([id, t]) => document.querySelector('[data-cell="' + id + '"]')?.textContent === t,
      [id, text],
    )
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text
        },
      },
    })
    window.showSaveFilePicker = async ({ suggestedName }) =>
      (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true })
  })
  await p.getByText('Available offline').waitFor()
  await p.reload()
  await p.getByText('Available offline').waitFor()
  await p.context().setOffline(true)
  p.on('dialog', (d) => d.accept())
  const stored = async (name) => {
    await p.locator('[role=status]:not(.copy-toast)').waitFor({ state: 'hidden' })
    assert.equal(await p.locator('[role=alert]').count(), 0)
    assert.ok(
      await p.evaluate(
        async (name) =>
          (await (await (await navigator.storage.getDirectory()).getFileHandle(name)).getFile()).size,
        name,
      ),
    )
  }
  try {
    for (const format of ['xlsx', 'ods']) {
      const name = 'sample.' + format
      await p
        .locator('#files')
        .setInputFiles({ name, buffer: Buffer.from(fixture(format)), mimeType: 'application/octet-stream' })
      await p.getByRole('button', { name: name + ' · People', exact: true }).waitFor()
      await expect('A2', 'Nick')
      await cell('A2').click()
      await click('Sheet options')
      const headers = p.getByLabel('Use first row as headers')
      await headers.check()
      const column = p.getByRole('columnheader').first()
      await column.getByRole('button', { name: 'Name', exact: true }).waitFor()
      await headers.uncheck()
      await column.getByRole('button', { name: 'A', exact: true }).waitFor()
      await p.keyboard.press('Escape')
      await cell('A2').click()
      await p.keyboard.press('ArrowRight')
      assert.equal(await cell('B2').getAttribute('aria-selected'), 'true')
      await p.keyboard.press('Shift+ArrowLeft')
      await p.keyboard.press('Control+c')
      await p.waitForFunction(() => window.copied === 'Nick\t2')
      await p.keyboard.press('Enter')
      await p.getByLabel('Formula bar').fill('Discard')
      await p.keyboard.press('Escape')
      await expect('B2', '2')
      await click('More')
      await expect('A1', 'Second')
      assert.match(p.url(), /#\/books\/[^/]+\/sheets\/\d+$/)
      await p.goBack()
      await expect('A2', 'Nick')
      assert.equal(await cell('B2').getAttribute('aria-selected'), 'true')
      await p.goForward()
      await expect('A1', 'Second')
      await p.reload()
      await expect('A1', 'Second')
      await p
        .getByRole('button', { name: name + ' · People', exact: true })
        .last()
        .click()
      await expect('A2', 'Nick')
      const edit = async (id, value) => {
        await cell(id).dblclick()
        const bar = p.getByLabel('Formula bar')
        await bar.fill(value)
        await bar.press('Enter')
      }
      await edit('C2', '=A2&" Smith"')
      await expect('C2', 'Nick Smith')
      await edit('A2', 'John')
      await expect('C2', 'John Smith')
      await p.keyboard.press('Control+z')
      await expect('C2', 'Nick Smith')
      await p.keyboard.press('Control+y')
      await expect('C2', 'John Smith')
      await click('Undo')
      await expect('C2', 'Nick Smith')
      await click('Redo')
      await expect('C2', 'John Smith')
      await cell('A2').click()
      await p.evaluate(() => {
        const data = new DataTransfer()
        data.setData('text/plain', 'Alex\t3')
        document.activeElement.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true }),
        )
      })
      await expect('C2', 'Alex Smith')
      await p.reload()
      await expect('C2', 'Alex Smith')
      await click('Column options for C')
      await click('Filter…')
      await p.getByRole('checkbox', { name: 'Alex Smith' }).check()
      await click('Apply')
      await p.getByText('1 of 2 rows', { exact: true }).waitFor()
      await cell('A1').waitFor({ state: 'detached' })
      await p.getByTitle('Select column C', { exact: true }).click()
      assert.equal(await p.locator('.heading[role=columnheader][aria-selected=true]').count(), 1)
      await p.keyboard.press('Control+c')
      await p.waitForFunction(() => window.copied === 'Alex Smith')
      await cell('C2').dblclick()
      assert.equal(await p.getByLabel('Formula bar').inputValue(), '=A2&" Smith"')
      await p.keyboard.press('Escape')
      await edit('A2', 'Jane')
      await p.getByText('0 of 2 rows', { exact: true }).waitFor()
      await click('Undo')
      await expect('C2', 'Alex Smith')
      await click('Download')
      await click('Visible values · XLSX')
      await stored('sample results.xlsx')
      await click('Clear all filters')
      await expect('A1', 'Name')
      await click('Column options for B')
      await click('Sort Z → A')
      await p.waitForFunction(() => document.querySelector('[data-cell="A2"]')?.dataset.rangeRow === '1')
      await edit('A2', 'Test')
      await expect('C2', 'Test Smith')
      await click('Undo')
      await expect('C2', 'Alex Smith')
      await click('Clear sort')
      await p.waitForFunction(() => document.querySelector('[data-cell="A2"]')?.dataset.rangeRow === '2')
      await p.locator('.width-grip').first().dblclick()
      await p.waitForFunction(() => document.querySelector('[data-cell="A2"]').offsetWidth < 90)
      await click('Download')
      await click('Save a copy')
      await stored('sample copy.' + format)
      await click('Actions')
      await click('Add to Sources')
      await click('Create snapshot')
      await p.getByText('Reusable, read-only tables.', { exact: false }).waitFor()
      await click('Workbook')
      await click('Actions')
      await click('Open as table')
      await click('Create snapshot')
      await p.locator('.grid td').filter({ hasText: 'Alex Smith' }).first().waitFor()
      await click('Download')
      await click('Download ' + format.toUpperCase())
      await stored('People.' + format)
      console.log(format, 'passed')
    }
    await click('sample.ods')
    await expect('C2', 'Alex Smith')
    await click('Storage')
    await click('Save backup')
    await stored('workspace.stb')
    const data = await p.evaluate(async () => {
      const file = await (
        await (await navigator.storage.getDirectory()).getFileHandle('workspace.stb')
      ).getFile()
      return Array.from(new Uint8Array(await file.arrayBuffer()))
    })
    await p
      .locator('input[accept=".stb"]')
      .setInputFiles({ name: 'backup.stb', buffer: Buffer.from(data), mimeType: 'application/octet-stream' })
    await expect('C2', 'Alex Smith')
    await click('sample.xlsx')
    await expect('C2', 'Alex Smith')
    console.log('Offline save and backup recovery passed')
    await click('Tables')
    await p.locator('.grid td').filter({ hasText: 'Alex Smith' }).first().waitFor()
    await click('sample.xlsx')
    await expect('C2', 'Alex Smith')
    await click('Actions')
    await p.getByText('Join or compare sheets', { exact: true }).click()
    await click('Preview')
    await p.locator('nav button[aria-pressed=true]').filter({ hasText: 'inner' }).waitFor()
    await p.locator('.grid td').filter({ hasText: 'Alex Smith' }).first().waitFor()
    await click('sample.xlsx')
    await p.getByTitle('Close workbook').click()
    await click('Closed sheets')
    await click('Reopen workbook')
    await expect('C2', 'Alex Smith')
    console.log('Stacks, joins and close recovery passed')

    const colored = openBook(fixture('xlsx'), 'xlsx')
    colored.styles[1] = { css: { backgroundColor: '#ff0000' } }
    colored.ensure(0).cells.get(key(2, 1)).style = 1
    await p.locator('#files').setInputFiles({
      name: 'colors.xlsx',
      buffer: Buffer.from(convertedWorkbook(colored)),
      mimeType: 'application/octet-stream',
    })
    await expect('A2', 'Nick')
    const openFilter = async (column) => {
      await click('Column options for ' + column)
      await click('Filter…')
      await p.locator('.choices label').first().waitFor()
    }
    await openFilter('B')
    assert.equal(await p.locator('.color-choices').count(), 0)
    await p.keyboard.press('Escape')
    await openFilter('A')
    const squares = p.locator('.color-choices button')
    assert.equal(await squares.count(), 2)
    assert.equal(await squares.locator('svg').count(), 0)
    const background = (node) => node.evaluate((el) => getComputedStyle(el).backgroundColor)
    assert.equal(await background(squares.last()), await background(cell('B2')))
    await click('#ff0000')
    assert.equal(await squares.locator('svg').count(), 1)
    await click('Apply')
    await cell('A1').waitFor({ state: 'detached' })
    await expect('A2', 'Nick')
    await openFilter('A')
    await click('#ff0000')
    await click('No color')
    await click('Apply')
    await expect('A1', 'Name')
    await cell('A2').waitFor({ state: 'detached' })
    await openFilter('A')
    await click('No color')
    await click('Apply')
    await expect('A2', 'Nick')
    console.log('Cell color filters passed')
  } catch (e) {
    console.log((await p.locator('body').innerText()).slice(0, 700))
    throw e
  }
})
