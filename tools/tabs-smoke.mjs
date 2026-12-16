import { browserTest } from './browser.mjs'
import { fixture } from './fixtures.mjs'
import assert from 'node:assert/strict'

await browserTest('dist', async (p) => {
  p.setDefaultTimeout(6000)
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  const pill = (text) => p.getByText(text, { exact: true }).waitFor()
  const active = (name) => p.locator('nav button[aria-pressed=true]').filter({ hasText: name }).waitFor()
  const upload = (name, buffer) =>
    p.locator('#files').setInputFiles({ name, buffer, mimeType: 'application/octet-stream' })
  const tabPositions = new Map()
  const attached = async () => {
    if (process.env.TAB_PREVIEW)
      await p.screenshot({
        path:
          process.env.TAB_PREVIEW +
          '-' +
          (await p.locator('.app').getAttribute('data-theme')) +
          '-' +
          (await p.locator('.paper').count()) +
          '.png',
      })
    const strip = await p.locator('nav').boundingBox()
    const grid = await p.locator('.paper,.grid').boundingBox()
    const width = p.viewportSize().width
    if (tabPositions.has(width)) assert.equal(strip.y, tabPositions.get(width))
    else tabPositions.set(width, strip.y)
    const row = p.locator('.formula-row')
    if (await p.locator('.paper').count()) {
      const formula = await row.boundingBox()
      assert.equal(strip.y + strip.height, formula.y)
      assert.equal(formula.width, strip.width)
      assert.equal(formula.y + formula.height, grid.y)
      assert.equal(
        await p.getByLabel('Formula bar').evaluate((el) => getComputedStyle(el).borderRadius),
        '0px',
      )
    } else {
      assert.equal(await row.count(), 0)
      assert.equal(strip.y + strip.height, grid.y)
    }
    assert.equal(strip.width, grid.width)
    assert.equal(await p.locator('.viewer-tools').count(), 1)
    for (const stack of await p.locator('.tab-stack').all()) {
      const rect = await stack.boundingBox()
      assert.equal(rect.width, rect.height)
    }
  }
  await p.getByText('Available offline').waitFor()
  const name = (i) => 'Orders ' + i + '.csv'
  for (let i = 1; i <= 11; i++) {
    await upload(name(i), Buffer.from('Company,City\nNorth ' + i + ',Austin\nSouth,Boston'))
    await active(name(i))
    await p.getByPlaceholder('Filter rows').fill('North ' + i)
    await pill('1 of 2 rows')
  }
  await p.reload()
  await click(name(1))
  await pill('1 of 2 rows')
  await p.getByText('North 1', { exact: true }).waitFor()
  await click(name(3))
  await click('Close sheet ' + name(2))
  await active(name(3))
  await click('Close sheet ' + name(3))
  await active(name(1))
  await click('Close sheet ' + name(1))
  await active(name(4))
  await click(name(7))
  await upload('Clients.xlsx', Buffer.from(fixture('xlsx')))
  await click('More')
  await upload('Finance.ods', Buffer.from(fixture('ods')))
  await pill('2 rows')
  await attached()
  await click('Clients.xlsx')
  await active('More')
  await click('Tables')
  await active(name(7))
  await pill('1 of 2 rows')
  await attached()
  await click('Settings')
  await p.getByRole('switch').uncheck()
  await click('Workbook')
  await p.setViewportSize({ width: 440, height: 800 })
  await click(name(11))
  await pill('1 of 2 rows')
  await attached()
  assert.ok(await p.locator('nav').evaluate((n) => n.scrollLeft > 0 && n.scrollWidth > n.clientWidth))
  await click('Clients.xlsx')
  await active('More')
  await attached()
  p.once('dialog', (d) => d.accept())
  await p.getByTitle('Close workbook').click()
  await active('Finance.ods')
  await click('Tables')
  await active(name(11))
  await click('Finance.ods')
  await p.reload()
  await click('Tables')
  await active(name(4))
  await click('Finance.ods')
  await click('More')
  await p.getByPlaceholder('Filter rows').fill('Absent')
  await pill('0 of 1 row')
  await click('Finance.ods · People')
  await pill('2 rows')
  await click('More')
  await pill('0 of 1 row')
  await click('Tables')
  for (let i = 4; i <= 11; i++) await click('Close sheet ' + name(i))
  await active('More')
  p.once('dialog', (d) => d.accept())
  await p.getByTitle('Close workbook').click()
  await p.getByText('Open a table', { exact: true }).waitFor()
  console.log('Attached tabs, stack memory, closing, overflow and uncapped filters passed')
})
