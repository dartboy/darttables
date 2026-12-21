import { browserTest } from './browser.mjs'
import { fixture } from './fixtures.mjs'
import assert from 'node:assert/strict'

await browserTest('dist', async (p) => {
  p.setDefaultTimeout(5000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.setViewportSize({ width: 1440, height: 860 })
  await p.getByText('Available offline').waitFor()
  await p.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => (window.copied = text) },
    }),
  )
  const paste = async (text, selector = 'body') =>
    p.evaluate(
      ([text, selector]) => {
        const clipboardData = new DataTransfer()
        clipboardData.setData('text/plain', text)
        document
          .querySelector(selector)
          .dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
      },
      [text, selector],
    )
  const copy = async (text, message, k = 'c') => {
    await p.evaluate(() => (window.copied = null))
    await p.keyboard.press('Meta+' + k)
    await p.waitForFunction(() => window.copied !== null)
    assert.equal(await p.evaluate(() => window.copied), text)
    await p.getByText('Copied ' + message, { exact: true }).waitFor()
  }
  const add = { modifiers: ['Meta'] }
  const cell = (r, c = 0, pane = '') =>
    p.locator(pane + ' [data-range-row="' + r + '"][data-range-col="' + c + '"]')
  await paste('225 W Station Sq Dr # 500\nOak St\nMain Street')
  await p.locator('.compare-offer').waitFor()
  await cell(0).waitFor()
  assert.ok((await p.locator('.grid').boundingBox()).width < 400)
  await p.locator('.compare-offer').click()
  const second = '.scratch-second textarea'
  // Check the settled paste box after the offer expands from its original bounds.
  const settle = () =>
    p.locator(second).evaluate(async (node) => {
      const animations = node.getAnimations()
      await Promise.all(animations.map((animation) => animation.finished))
      return animations.length
    })
  assert.ok(await settle())
  const left = await p.locator('.grid').boundingBox()
  const right = await p.locator(second).boundingBox()
  for (const key of ['width', 'height', 'y'])
    assert.ok(Math.abs(left[key] - right[key]) <= 1, JSON.stringify({ left, right }))
  await p.evaluate(() => {
    window.animated = []
    const animate = Element.prototype.animate
    Element.prototype.animate = function (frames, options) {
      window.animated.push([this.className, frames])
      return animate.call(this, frames, options)
    }
  })
  await paste('Oak St\nElm St', second)
  await cell(0, 0, '.pane-2').waitFor()
  // The brand animation stays paused until interaction.
  await p.locator('.scratch-layout').evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished)),
  )
  const animations = await p.evaluate(() => window.animated)
  assert.ok(
    animations.some(
      ([name, frames]) => name.includes('pane-1') && frames[0].transform.startsWith('translateX(-'),
    ),
  )
  assert.ok(animations.some(([name, frames]) => name.includes('pane-2') && frames[0].opacity === 0))

  await p.locator('.pane-0 .column-label').click()
  await p.locator('.pane-1 .column-label').click(add)
  await copy('225 W Station Sq Dr # 500\tOak St\r\nOak St\tElm St\r\nMain Street\t', '3 rows')
  const a = cell(0, 0, '.pane-0'),
    b = cell(1, 0, '.pane-2'),
    c = cell(0, 0, '.pane-1')
  await a.click()
  await c.click()
  assert.equal(await a.getAttribute('aria-selected'), 'false')
  await b.click(add)
  await a.click(add)
  await copy('225 W Station Sq Dr # 500\t\tOak St\r\n\tOak St\t', '3 values')
  await p.locator('h1').click()
  assert.equal(await p.locator('[data-range-row][aria-selected=true]').count(), 0)
  await paste('a\tb\tc\td\ne\tf\tg\th\ni\tj\tk\tl')
  await cell(2, 3).click()
  await cell(0, 0).click(add)
  await cell(0, 3).click(add)
  await copy('a\td\r\n\tl', '3 values')
  await p.locator('[data-row-number]').nth(1).click()
  await copy('e\tf\tg\th', '1 row')
  await p.getByTitle('Select column A', { exact: true }).click()
  await p.getByTitle('Select column D', { exact: true }).click(add)
  await cell(1, 0).click(add)
  await copy('a\td\r\n\th\r\ni\tl', '3 rows')
  const list = Array.from({ length: 110 }, (_, i) => 'value' + i)
  await paste(list.join('\n'))
  await p.getByText('value0', { exact: true }).waitFor()
  await cell(0).waitFor()
  await p.getByTitle('Select column A', { exact: true }).click()
  await cell(2).click(add)
  assert.equal(await p.locator('[data-range-row][aria-selected=true]').count(), 99)
  await p.getByRole('button', { name: 'Next', exact: true }).click()
  await p.getByText('value100', { exact: true }).waitFor()
  assert.equal(await p.locator('[data-range-row][aria-selected=true]').count(), 10)
  await cell(1).click(add)
  await copy(list.filter((_, i) => i !== 2 && i !== 101).join('\r\n'), '108 values')
  await cell(1).click()
  await p.keyboard.press('Meta+a')
  await copy(list.join('\r\n'), '110 values')
  await p.getByRole('link', { name: 'Settings', exact: true }).click()
  await p.getByRole('switch', { name: 'Dark mode' }).click()
  await paste('Light mode\nTest')
  await p.getByText('Light mode', { exact: true }).waitFor()
  await p.locator('.compare-offer').click()
  await settle()
  await p.setViewportSize({ width: 800, height: 780 })
  assert.ok((await p.locator(second).boundingBox()).y < (await p.locator('.grid').boundingBox()).y)
  await p.setViewportSize({ width: 1440, height: 860 })
  await p.getByRole('link', { name: 'Workbook', exact: true }).first().click()
  await p.locator('#files').setInputFiles({
    name: 'table.csv',
    buffer: Buffer.from('First,Second\na,b\nc,delta'),
    mimeType: 'text/csv',
  })
  await cell(1, 1).click()
  await p.keyboard.press('Meta+a')
  await copy('a\tb\r\nc\tdelta', '2 rows')
  await cell(1, 1).dblclick()
  const editor = cell(1, 1).locator('input')
  await editor.press('End')
  await editor.press('ControlOrMeta+a')
  assert.deepEqual(await editor.evaluate((el) => [el.selectionStart, el.selectionEnd]), [0, 5])
  await editor.press('Escape')
  await p.locator('#files').setInputFiles({
    name: 'pin.xlsx',
    buffer: Buffer.from(fixture('xlsx')),
    mimeType: 'application/octet-stream',
  })
  const sheet = (id) => p.locator('[data-cell="' + id + '"]')
  await p.getByText('Nick', { exact: true }).waitFor()
  await sheet('B2').click()
  await p.keyboard.press('Meta+a')
  await copy('Name\t1\r\nNick\t2', '2 rows')
  await sheet('A1').click()
  await sheet('B2').click(add)
  await copy('Name\t\r\n\t2', '2 values', 'x')
  await p.waitForFunction(() => document.querySelector('[data-cell=A1]').textContent === '')
  assert.equal(await sheet('A2').textContent(), 'Nick')
  assert.equal(await sheet('B1').textContent(), '1')
  await p.keyboard.press('Control+z')
  await p.getByText('Name', { exact: true }).waitFor()
  await p.locator('.paper [data-row-number]').nth(1).click()
  await copy('Nick\t2', '1 row')
  await sheet('A1').click()
  await sheet('B2').click(add)
  await p.keyboard.press('Delete')
  await p.waitForFunction(() => document.querySelector('[data-cell=B2]').textContent === '')
  assert.equal(await sheet('B1').textContent(), '1')
  assert.equal(await sheet('A2').textContent(), 'Nick')
  await p.keyboard.press('Control+z')
  await p.getByText('Name', { exact: true }).waitFor()
  await p.locator('.paper').evaluate((node) => node.scrollTo(280, 310))
  await p.waitForFunction(() => document.querySelector('.paper').scrollTop > 250)
  await p.locator('[data-cell=I38]').waitFor()
  const pinned = await p.locator('.paper').evaluate((node) => {
    const rect = node.getBoundingClientRect()
    return [
      node.querySelector('[role=rowheader]').getBoundingClientRect().left - rect.left,
      node.querySelector('[role=columnheader]').getBoundingClientRect().top - rect.top,
    ]
  })
  assert.ok(
    pinned.every((d) => Math.abs(d) <= 1),
    JSON.stringify(pinned),
  )
  await p.locator('.paper').evaluate((node) => node.scrollTo(0, 0))
  await sheet('A2').click()
  await p.evaluate(
    () =>
      (navigator.clipboard.writeText = async () => {
        throw Error('Clipboard denied')
      }),
  )
  await p.keyboard.press('Meta+x')
  await p.getByText('Clipboard denied', { exact: false }).waitFor()
  assert.equal(await sheet('A2').textContent(), 'Nick')
  assert.deepEqual(errors, [])
  console.log('Shared selection, paste sizing, paging, worksheet cut and sticky axes passed')
})
