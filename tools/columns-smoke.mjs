import { tableWriter } from '../src/book/export.js'
import { browserTest } from './browser.mjs'
import { fixture } from './fixtures.mjs'
import assert from 'node:assert/strict'

await browserTest('dist', async (p) => {
  p.setDefaultTimeout(6000)
  const upload = (name, buffer) =>
    p.locator('#files').setInputFiles({ name, buffer, mimeType: 'application/octet-stream' })
  const headers = p.locator('.grid .column-label')
  const tabs = p.locator('.sheet-tab [aria-pressed]')
  const row = p.locator('.grid tbody tr').first().locator('td')
  const check = async (locator, values) => {
    await p.waitForFunction(
      ([selector, expected]) =>
        JSON.stringify([...document.querySelectorAll(selector)].map((e) => e.textContent.trim())) ===
        JSON.stringify(expected),
      [locator, values],
    )
  }
  await p.getByText('Available offline').waitFor()
  for (const name of ['one.csv', 'two.csv', 'three.csv']) {
    await upload(name, Buffer.from('First,Second,Third\na,b,c\nd,e,f'))
    await p.locator('nav button[aria-pressed=true]').filter({ hasText: name }).waitFor()
    await headers.first().waitFor()
  }
  await tabs.first().dragTo(tabs.last())
  await check('.sheet-tab [aria-pressed]', ['two.csv', 'three.csv', 'one.csv'])
  await headers.first().dragTo(headers.last())
  await check('.grid .column-label', ['Second', 'Third', 'First'])
  assert.deepEqual(await row.allTextContents(), ['1', 'b', 'c', 'a'])
  const prompt = p.getByRole('button', { name: 'delete column?' })
  await headers.nth(1).click()
  await p.keyboard.press('Backspace')
  await prompt.waitFor()
  assert.deepEqual(await row.allTextContents(), ['1', 'b', 'c', 'a'])
  await p.keyboard.press('Escape')
  await prompt.waitFor({ state: 'hidden' })
  for (const key of ['Enter', 'Delete', 'click']) {
    await headers.nth(1).click()
    await p.keyboard.press('Delete')
    await prompt.waitFor()
    if (key === 'click') await prompt.click()
    else await p.keyboard.press(key)
    await check('.grid .column-label', ['Second', 'First'])
    assert.deepEqual(await row.allTextContents(), ['1', 'b', 'a'])
    await p.keyboard.press('Control+z')
    await check('.grid .column-label', ['Second', 'Third', 'First'])
    assert.deepEqual(await row.allTextContents(), ['1', 'b', 'c', 'a'])
  }
  await p.reload()
  await check('.sheet-tab [aria-pressed]', ['two.csv', 'three.csv', 'one.csv'])
  await check('.grid .column-label', ['Second', 'Third', 'First'])
  await p.keyboard.press('Control+y')
  await check('.grid .column-label', ['Second', 'First'])
  await p.keyboard.press('Control+z')
  await check('.grid .column-label', ['Second', 'Third', 'First'])
  await p.keyboard.press('Control+z')
  await check('.grid .column-label', ['First', 'Second', 'Third'])
  assert.deepEqual(await row.allTextContents(), ['1', 'a', 'b', 'c'])
  await upload('Book.xlsx', Buffer.from(fixture('xlsx')))
  const letters = p.locator('.paper .column-label')
  await p.locator('[data-cell=A2]').getByText('Nick').waitFor()
  await p.locator('[role=columnheader][draggable=true]').first().waitFor()
  await letters.first().dragTo(letters.nth(1))
  await p.waitForFunction(
    () =>
      document.querySelector('[data-cell=B2]').getBoundingClientRect().left <
      document.querySelector('[data-cell=A2]').getBoundingClientRect().left,
  )
  await p.locator('[data-cell=A2]').click()
  assert.equal(await p.getByLabel('Formula bar').inputValue(), 'Nick')
  await p.reload()
  await p.locator('[data-cell=A2]').getByText('Nick').waitFor()
  assert.ok(
    (await p.locator('[data-cell=B2]').boundingBox()).x < (await p.locator('[data-cell=A2]').boundingBox()).x,
  )
  await p.evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/plain', 'red\tgreen\tblue-sky\n1\t2\t3')
    document.body.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    )
  })
  await check('.grid .column-label', ['A', 'B', 'C'])
  await headers.last().dragTo(headers.first())
  await check('.grid .column-label', ['C', 'A', 'B'])
  await headers.first().click()
  await p.keyboard.press('Backspace')
  await prompt.waitFor()
  await p.keyboard.press('Backspace')
  await check('.grid .column-label', ['A', 'B'])
  await p.keyboard.press('Control+z')
  await check('.grid .column-label', ['C', 'A', 'B'])
  assert.deepEqual(await row.allTextContents(), ['1', 'blue-sky', 'red', 'green'])
  await p.getByRole('button', { name: 'Column options for C', exact: true }).click()
  await p.getByRole('button', { name: 'Hyphens to underscores' }).click()
  await p.getByText('blue_sky', { exact: true }).waitFor()
  await p.getByRole('link', { name: 'Workbook', exact: true }).first().click()
  const writer = tableWriter('xlsx')
  writer.append([
    ['Amount', 'Keep', 'Other', 'Code'],
    ['1,000,000,001.99', '4.2', '-2,345.6', 'x_y'],
    ['1', '2', '3', 'ab-c-d'],
  ])
  for (const ext of ['csv', 'xlsx']) {
    const csv = 'Amount,Keep,Other,Code\n"1,000,000,001.99",4.2,"-2,345.6",x_y\n1,2,3,ab-c-d'
    await upload('numbers.' + ext, Buffer.from(ext === 'csv' ? csv : writer.finish()))
    const scope = p.locator(ext === 'csv' ? '.grid' : '.paper')
    const labels = scope.locator('.column-label')
    const expectValue = (text) => scope.getByText(text, { exact: true }).waitFor()
    const action = async (name) => {
      await p.getByRole('button', { name: 'Actions', exact: true }).click()
      await p.getByRole('button', { name, exact: true }).click()
    }
    await expectValue('1,000,000,001.99')
    const caret = scope.getByRole('button', { name: /^Column options for / }).nth(3)
    const replace = p.getByRole('button', { name: 'Hyphens to underscores' })
    await scope
      .getByRole('button', { name: /^Column options for / })
      .nth(1)
      .click()
    await p.locator('.column-menu[aria-busy=false]').waitFor()
    assert.equal(await replace.count(), 0)
    await p.keyboard.press('Escape')
    await caret.click()
    await replace.click()
    await expectValue('ab_c_d')
    await expectValue('x_y')
    await caret.click()
    await replace.waitFor()
    assert.ok(await replace.isDisabled())
    await p.keyboard.press('Escape')
    await p.keyboard.press('Control+z')
    await expectValue('ab-c-d')
    await labels.first().click()
    await labels.nth(2).click({ modifiers: ['Meta'] })
    await action('Strip number formatting')
    await expectValue('1000000001.99')
    await expectValue('-2345.6')
    await action('Drop decimals')
    await expectValue('1000000001')
    await expectValue('-2345')
    await expectValue('4.2')
    await p.keyboard.press('Control+z')
    await expectValue('1000000001.99')
    await expectValue('-2345.6')
    await p.keyboard.press('Control+y')
    await expectValue('-2345')
  }
  console.log('Tab and column drag, worksheet order, deletion confirmation and undo passed')
})
