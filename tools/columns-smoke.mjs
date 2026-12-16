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
    data.setData('text/plain', 'red\tgreen\tblue\n1\t2\t3')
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
  assert.deepEqual(await row.allTextContents(), ['1', 'blue', 'red', 'green'])
  console.log('Tab and column drag, worksheet order, deletion confirmation and undo passed')
})
