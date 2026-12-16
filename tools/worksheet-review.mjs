import { browserTest } from './browser.mjs'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const file = process.argv[2]
if (!file) throw Error('Pass the path to the local Pittsburgh workbook')
const output = await mkdtemp(join(tmpdir(), 'sheet-review-'))
console.log(output)
await browserTest('dist', async (p) => {
  p.setDefaultTimeout(6000)
  await p.setViewportSize({ width: 1440, height: 870 })
  const shot = async (name) => {
    await p.waitForTimeout(300)
    await p.screenshot({ path: join(output, name + '.png') })
  }
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  await p.evaluate(() => {
    window.showSaveFilePicker = async () =>
      (await navigator.storage.getDirectory()).getFileHandle('review.xlsx', { create: true })
  })
  await p.locator('#files').setInputFiles(file)
  await p.locator('[data-cell="B3"]').filter({ hasText: 'Numbers' }).waitFor()
  await shot('summary')
  assert.ok(
    await p
      .locator('[data-cell="B3"]')
      .evaluate((el) => el.offsetHeight >= 66 && el.firstChild.scrollHeight <= el.offsetHeight),
  )
  await click('First 250 by industry - Custom2')
  const heading = p.locator('[data-cell="A3"]').filter({ hasText: 'Advertising' })
  await heading.waitFor()
  await shot('industry')
  await p.locator('[data-cell="B2"]').click()
  await click('Sheet options')
  await click('Use row 2 as header')
  await p.getByPlaceholder('Filter rows').fill('9rooftops')
  await p.getByText(/^1 of [0-9,]+ rows$/).waitFor()
  await heading.waitFor()
  await shot('filter')
  assert.equal(await p.locator('[data-cell="A6"]').count(), 0)
  const grip = await p.locator('.width-grip').nth(1).boundingBox()
  await p.mouse.move(grip.x + 3, grip.y + 8)
  await p.mouse.down()
  await p.mouse.move(grip.x + 73, grip.y + 8, { steps: 5 })
  await p.mouse.up()
  await p.waitForFunction(() => document.querySelector('[data-cell="B2"]').offsetWidth > 270)
  await click('Download')
  await click('Save a copy')
  await p.locator('[role=status]').waitFor({ state: 'hidden' })
  const bytes = await p.evaluate(async () =>
    Array.from(
      new Uint8Array(
        await (
          await (await (await navigator.storage.getDirectory()).getFileHandle('review.xlsx')).getFile()
        ).arrayBuffer(),
      ),
    ),
  )
  await writeFile(join(output, 'review.xlsx'), Buffer.from(bytes))
  await click('Undo')
  await p.waitForFunction(() => document.querySelector('[data-cell="B2"]').offsetWidth < 210)
  await click('Clear all filters')
  await p.locator('[data-cell="A9"]').waitFor()
  await click('Sheet options')
  await p.getByLabel('Original colors').check()
  await p.keyboard.press('Escape')
  await shot('original')
  await click('Sheet options')
  await p.getByLabel('Original colors').uncheck()
  await p.keyboard.press('Escape')
  await p.setViewportSize({ width: 950, height: 740 })
  await p.locator('.paper').evaluate((el) => el.scrollTo(280, 1100))
  await shot('scroll')
  await p.locator('.paper').evaluate((el) => el.scrollTo(0, 0))
  await p.locator('.app').evaluate((el) => (el.style.zoom = '1.15'))
  await shot('zoom')
  await p.locator('.app').evaluate((el) => (el.style.zoom = ''))
  await p.setViewportSize({ width: 1440, height: 870 })
  await click('Settings')
  await p.getByRole('switch').uncheck()
  await click('Workbook')
  await heading.waitFor()
  await shot('light')
  await click('Source and scope')
  await p.locator('[data-cell="A1"]').waitFor()
  assert.equal(await p.locator('[data-cell="A1"]').innerText(), '')
  assert.equal(await p.locator('[role=alert]').count(), 0)
})
