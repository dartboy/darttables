import { browserTest, clickControl } from './browser.mjs'
import assert from 'node:assert/strict'
await browserTest('dist', async (p) => {
  p.setDefaultTimeout(6000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const click = (name) => clickControl(p, name)
  async function filter(name) {
    await click('Column options for ' + name)
    await click('Filter…')
  }
  const visible = (text) => p.getByText(text, { exact: true }).first().waitFor()
  const file = (name, text) => ({ name, buffer: Buffer.from(text), mimeType: 'text/plain' })
  const upload = (...files) => p.locator('input[type=file]').first().setInputFiles(files)
  const box = p.getByRole('dialog')
  const capture = async (name) => {
    // Let the ResizeObserver reposition the dialog after its contents grow.
    await box.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    const bounds = await box.boundingBox(),
      viewport = p.viewportSize()
    assert(
      bounds.x >= 0 &&
        bounds.y >= 0 &&
        bounds.x + bounds.width <= viewport.width &&
        bounds.y + bounds.height <= viewport.height,
    )
    if (process.env.FILTER_SCREENSHOTS) await box.screenshot({ path: '/tmp/st-filter-' + name + '.png' })
  }
  const choice = (v) => box.getByRole('checkbox', { name: v, exact: true })
  const search = box.getByRole('searchbox')
  const values = () => p.locator('tbody td:nth-child(2)').allTextContents()
  await visible('Available offline')
  await p.addInitScript(() => {
    window.showSaveFilePicker = async () =>
      (await navigator.storage.getDirectory()).getFileHandle('filtered.csv', { create: true })
  })
  await upload(
    file(
      'test.csv',
      'Name,Number\n' + Array.from({ length: 250 }, (_, i) => 'item' + i + ',' + i).join('\n'),
    ),
  )
  async function copyColumn(name, expected) {
    await p.evaluate(() => {
      window.copied = null
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          write: async ([item]) => {
            window.copied = await (await item.getType('text/plain')).text()
          },
        },
      })
    })
    await p.getByTitle('Select column ' + name, { exact: true }).click()
    await p.keyboard.press('Control+c')
    await p.waitForFunction(() => window.copied !== null)
    assert.deepEqual((await p.evaluate(() => window.copied)).split(/\r?\n/), expected)
  }
  await click('Next')
  await visible('item100')
  await copyColumn(
    'Name',
    Array.from({ length: 250 }, (_, i) => 'item' + i),
  )
  await click('Previous')
  await visible('item0')
  await filter('Name')
  await choice('item0').waitFor()
  assert.equal(await box.locator('input:checked').count(), 0)
  await click('Show more values')
  await choice('item99').waitFor()
  await search.evaluate((input) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'item2\nitem249')
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await choice('item249').waitFor()
  assert.equal(await box.getByRole('checkbox').count(), 2)
  await click('All')
  await search.fill('item2')
  await choice('item20').waitFor()
  await click('Exact')
  await choice('item20').waitFor({ state: 'detached' })
  await choice('item2').waitFor()
  assert.equal(await box.locator('.choices input').count(), 1)
  await search.fill('ITEM2')
  await visible('No matching values')
  await click('Exact')
  await choice('item20').waitFor()
  await click('None')
  await search.fill('item249')
  await choice('item249').check()
  await click('+ Add condition')
  await click('Invert')
  await click('Apply')
  await visible('249 of 250 rows')
  await filter('Name')
  await choice('item0').waitFor()
  assert(await choice('item0').isChecked())
  assert.equal(await box.getByLabel('Operator').count(), 0)
  await click('None')
  await search.fill('item249')
  await click('All')
  await click('Apply')
  await visible('1 of 250 rows')
  await visible('item249')
  await p.reload()
  await visible('item249')
  async function copyRow(text) {
    await p.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.copied = text
          },
        },
      }),
    )
    await p.locator('td[data-range-col="0"]').first().dragTo(p.locator('td[data-range-col="1"]').first())
    await p.keyboard.press('Control+c')
    assert.equal(await p.evaluate(() => window.copied), text)
  }
  await click('Download')
  await click('Download CSV')
  await p.locator('[role=status]').waitFor({ state: 'hidden' })
  assert.equal(
    (
      await p.evaluate(async () =>
        (
          await (await (await navigator.storage.getDirectory()).getFileHandle('filtered.csv')).getFile()
        ).text(),
      )
    ).trim(),
    'Name,Number\r\nitem249,249',
  )
  await click('Clear all filters')
  await filter('Number')
  await click('+ Add condition')
  await box.getByLabel('Operator').selectOption('greater than')
  assert.equal(await box.getByRole('alert').count(), 0)
  assert(await box.getByText('Apply').isEnabled())
  await box.getByLabel('Condition value').fill('247')
  await click('+ Add condition')
  const connector = box.locator('.connector')
  await box.getByLabel('Remove condition').first().press('Tab')
  assert.equal(await connector.innerText(), 'AND')
  await connector.press('Enter')
  assert.equal(await connector.innerText(), 'OR')
  await box.getByLabel('Condition value').last().fill('0')
  await click('+ Add group')
  await box.getByLabel('Operator').last().selectOption('less than')
  await box.getByLabel('Condition value').last().fill('10')
  await capture('column')
  await click('Apply')
  await visible('1 of 250 rows')
  assert.deepEqual(await values(), ['item0'])
  await filter('Name')
  await choice('item0').waitFor()
  await choice('item0').check()
  await search.fill('item')
  await p.keyboard.press('Escape')
  await box.waitFor({ state: 'hidden' })
  await click('Clear all filters')
  await click('Filter')
  await click('+ Add condition')
  await box.getByLabel('Operator').selectOption('equals')
  await box.getByLabel('Condition value').fill('item3')
  await click('+ Add condition')
  await box.getByLabel('Column').last().selectOption({ label: 'Number' })
  await box.getByLabel('Operator').last().selectOption('greater than')
  await box.getByLabel('Condition value').last().fill('247')
  await connector.hover()
  assert.equal(await connector.innerText(), 'AND')
  await connector.click()
  await p.mouse.move(0, 0)
  assert.equal(await connector.innerText(), '||')
  await capture('table')
  const preview = await box.locator('.preview').innerText()
  await click('+ Add condition')
  await box.getByLabel('Operator').last().selectOption('less than')
  await box.getByLabel('Condition value').last().fill('oops')
  await click('+ Add group')
  assert.equal(await box.locator('.preview').innerText(), preview)
  assert.equal(await box.getByRole('alert').count(), 0)
  await click('Apply')
  await visible('3 of 250 rows')
  assert.deepEqual(await values(), ['item3', 'item248', 'item249'])
  await click('Column options for Number')
  await click('Sort A → Z')
  await p.locator('tbody tr:first-child td:nth-child(2)').filter({ hasText: 'item248' }).waitFor()
  assert.deepEqual(await values(), ['item248', 'item249', 'item3'])
  await copyColumn('Number', ['248', '249', '3'])
  await click('Column options for Number')
  await click('Sort 0 → 9')
  await p.locator('tbody tr:first-child td:nth-child(2)').filter({ hasText: 'item3' }).waitFor()
  await copyColumn('Number', ['3', '248', '249'])
  await filter('Number')
  await choice('249').check()
  await click('Apply')
  await visible('1 of 250 rows')
  await p.reload()
  await visible('item249')
  await click('Filter')
  assert.equal(await box.getByLabel('Column').count(), 2)
  assert.equal(await box.getByLabel('Column').last().inputValue(), '1')
  await click('Clear')
  await click('+ Add condition')
  await click('+ Add group')
  assert.equal(await box.locator('.preview').count(), 0)
  await click('Apply')
  await visible('1 of 250 rows')
  await click('Clear all filters')
  await click('Settings')
  await click('Manage sources')
  await upload(file('source.csv', 'Name,Number\na,1\nb,2'))
  await click('Open in Viewer')
  await filter('Number')
  await choice('2').check()
  await click('Apply')
  await visible('1 of 2 rows')
  assert.deepEqual(await values(), ['b'])
  await copyRow('b\t2')
  await click('Drop Duplicates')
  assert.deepEqual(await p.locator('.list-results .column-label').allTextContents(), [
    'Unique values',
    'Times seen',
  ])
  assert.deepEqual(await values(), [])
  const input = await p.getByLabel('List values').boundingBox()
  const output = await p.locator('.list-results').boundingBox()
  assert(output.x > input.x && output.y === input.y)
  const fits = () =>
    p
      .locator('main, .list-tool > section')
      .evaluateAll((elements) => elements.every((el) => el.scrollHeight <= el.clientHeight))
  assert(await fits())
  assert(Math.abs(input.width - output.width) <= 1 && Math.abs(input.height - output.height) <= 1)
  await p.getByLabel('List values').fill(Array.from({ length: 510 }, (_, i) => 'v' + i).join('\n'))
  const viewport = p.viewportSize()
  await p.setViewportSize({ width: 1536, height: 640 })
  assert(await fits())
  await p.setViewportSize(viewport)
  const labelStyle = (locator) =>
    locator.evaluate((el) => {
      const { backgroundColor, color, boxShadow } = getComputedStyle(el)
      return { backgroundColor, color, boxShadow }
    })
  const header = p.locator('.list-results th').nth(1)
  const idleHeader = await labelStyle(header)
  await copyColumn(
    'Unique values',
    Array.from({ length: 510 }, (_, i) => 'v' + i),
  )
  assert.deepEqual(await labelStyle(header), idleHeader)
  await filter('Unique values')
  await search.fill('v509')
  await choice('v509').check()
  await click('Apply')
  assert.deepEqual(await values(), ['v509'])
  await p.getByLabel('List values').fill('a\na\nb')
  await filter('Times seen')
  await click('All')
  await choice('1').uncheck()
  await choice('2').uncheck()
  await click('Apply')
  assert.deepEqual(await values(), ['a', 'b'])
  await filter('Times seen')
  await choice('2').check()
  await click('Apply')
  assert.deepEqual(await values(), ['a'])
  await click('Filter')
  await click('+ Add condition')
  await box.getByLabel('Condition value').fill('b')
  await click('Apply')
  await visible('0 matching rows')
  await click('Clear all filters')
  assert.deepEqual(await values(), ['a', 'b'])
  const rowNumber = p.locator('.list-results [data-row-number]').first()
  const idleNumber = await labelStyle(rowNumber)
  await rowNumber.click()
  assert.deepEqual(await labelStyle(rowNumber), idleNumber)
  assert.equal(await p.locator('.list-results [data-range-row][aria-selected=true]').count(), 2)
  await copyRow('a\t2')
  await click('Clear')
  assert.deepEqual(await values(), [])
  assert.equal(await p.locator('.list-results .column-label').count(), 2)
  await click('Compare Lists')
  await p.getByLabel('List 2 values').fill('a')
  await visible('Not in List 1')
  await p.getByLabel('List 2 values').fill('')
  await p.getByLabel('List 1 values').fill(Array.from({ length: 30 }, (_, i) => i).join('\n'))
  assert.equal(await p.getByText('Not in List 2', { exact: true }).count(), 30)
  await click('Add list')
  assert.equal(await p.getByText('Not in List 3', { exact: true }).count(), 30)
  await click('Compare')
  await p.waitForFunction(() => {
    const main = document.querySelector('main')
    return main.scrollTop > 0 && main.scrollHeight - main.clientHeight - main.scrollTop < 1
  })
  await click('Remove List 3')
  await p.getByLabel('List 1 values').fill('a\nb')
  await p.getByLabel('List 2 values').fill('a')
  await filter('Results')
  await choice('In all').check()
  await click('Apply')
  assert.deepEqual(await values(), ['a'])
  await copyRow('a\tIn all')
  await click('Settings')
  await p.getByRole('switch').uncheck()
  await click('Custom Workflows')
  p.once('dialog', (d) => d.accept())
  await upload(
    file(
      'flags.ts',
      `import {defineWorkflow} from 'darttables'
 export default defineWorkflow({id:'flags',name:'Flags test',tests:[()=>{}],sources:{},inputs:[],
 outputs:{tables:{Main:{columns:['Key','Flags'],flags:{column:'Flags'}},Details:{columns:['Key','Amount']}}},
 async run(ctx){
 const main=ctx.output('Main'),details=ctx.output('Details')
 await main.row(['first'],{flags:['red','green']})
 await main.row(['second'],{flags:['green']})
 await details.row(['second','22'])
 await details.row(['first','22'])
 await details.row(['second','33'])
 }})`,
    ),
  )
  await click('Run workflow')
  await filter('Flags')
  await choice('red').check()
  await capture('flags')
  await click('Invert')
  await click('Apply')
  await visible('1 matching rows')
  assert.deepEqual(await values(), ['second'])
  await click('Filter')
  await click('+ Add condition')
  await box.getByLabel('Column').selectOption({ label: 'Flags' })
  await box.getByLabel('Condition value').fill('green')
  await click('Apply')
  await copyRow('second\tgreen')
  await click('second')
  await click('Column options for Amount')
  await click('Sort Z → A')
  await p.locator('tbody tr:first-child td:nth-child(3)').filter({ hasText: '33' }).waitFor()
  await copyColumn('Amount', ['33', '22'])
  await filter('Amount')
  await choice('22').check()
  await click('Apply')
  await visible('1 matching rows')
  assert.deepEqual(await values(), ['second'])
  assert.deepEqual(errors, [])
  console.log('Column filters passed on sheets, sources, lists, workflow flags and related rows')
})
