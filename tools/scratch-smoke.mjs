import { browserTest, clickControl } from './browser.mjs'
import assert from 'node:assert/strict'
await browserTest('dist', async (p) => {
  p.setDefaultTimeout(5000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const click = (name, scope = p) => clickControl(scope, name)
  const wait = (text, scope = p) => scope.getByText(text, { exact: true }).first().waitFor()
  const paste = (text, selector = 'body') =>
    p.evaluate(
      ({ text, selector }) => {
        const data = new DataTransfer()
        data.setData('text/plain', text)
        document
          .querySelector(selector)
          .dispatchEvent(
            new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
          )
      },
      { text, selector },
    )
  await wait('Available offline')
  try {
    await p.evaluate(() => {
      window.reads = 0
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          readText: async () => {
            window.reads++
            return 'test close'
          },
        },
      })
    })
    await click('Scratchpad')
    await wait('Paste a table')
    assert.equal(await p.evaluate(() => window.reads), 0)
    await click('Paste')
    await wait('test close')
    await click('Close list')
    await wait('Paste a table')
    assert.equal(await p.evaluate(() => window.reads), 1)
    await click('History (1)')
    await click('Open')
    await wait('test close')
    await p.keyboard.press('Control+z')
    await wait('History (0)')
    await click('Compare Lists')
    await p.evaluate(() => {
      delete navigator.clipboard
    })
    await p.locator('textarea').first().focus()
    await paste('Leave native paste alone', 'textarea')
    assert.match(p.url(), /compare-lists$/)
    await p.locator('textarea').first().fill('draft list')
    await p.getByRole('heading', { name: 'Compare lists' }).click()
    await paste('accidental')
    await wait('accidental')
    await p.keyboard.press('Control+z')
    await p.waitForURL('**/#/compare-lists')
    assert.equal(await p.locator('textarea').first().inputValue(), 'draft list')
    await click('Settings')
    await paste('a\nA\nb\nC')
    await wait('3 unique')
    await p.keyboard.press('Control+z')
    await p.waitForURL('**/#/settings')
    await paste('Name\tAmount\nAlice\t001\nalice\t002\nBob\t003')
    await wait('001')
    await click('Table options')
    await p.getByLabel('Use first row as headers').click()
    await p.keyboard.press('Escape')
    await p.getByLabel('Column options for Name').click()
    await click('Make list')
    await wait('2 unique')
    await click('2 unique')
    await p.locator('.repeated tbody').waitFor()
    assert.equal(await p.locator('tbody tr').count(), 2)
    await click('Deduplicate')
    await wait('2 values')
    await p.keyboard.press('Control+z')
    await wait('3 values')
    await p.locator('.compare-offer').click()
    const second = p.locator('.scratch-second textarea')
    assert.ok(await second.evaluate((el) => document.activeElement === el))
    await second.press('Escape')
    await p.locator('.compare-offer').click()
    await paste('alice\nCarol', '.scratch-second textarea')
    const result = p.locator('.pane-2')
    await wait('1 In both', result)
    await wait('Not in Name', result)
    const left = p.locator('.pane-0'),
      right = p.locator('.pane-1')
    const editor = p.locator('.list-editor')
    await p.waitForFunction(() => !document.querySelector('.pane-2').getAnimations().length)
    assert.equal(await result.locator('.flag-cell.flag-0').innerText(), 'In both')
    assert.equal(await result.locator('.flag-cell').count(), 3)
    const bounds = await left.locator('.grid').boundingBox()
    await left.locator('.paste-more').click()
    assert.deepEqual(await editor.boundingBox(), bounds)
    assert.equal(await editor.inputValue(), 'Alice\nalice\nBob\n')
    assert.equal(await editor.evaluate((e) => e.selectionStart), 16)
    await editor.press('C')
    await wait('C', result)
    await editor.pressSequentially('arol')
    await wait('2 In both', result)
    assert.equal(await result.locator('.flag-cell.flag-0').count(), 2)
    await editor.press('Shift+Enter')
    await editor.pressSequentially('Extra')
    await wait('Extra', result)
    await editor.press('ControlOrMeta+a')
    await editor.press('Backspace')
    await wait('2 Not in Name', result)
    await editor.press('Escape')
    await wait('1 In both', result)
    await left.locator('.paste-more').click()
    await editor.press('Enter')
    await editor.waitFor({ state: 'hidden' })
    await right.locator('.paste-more').click()
    await editor.fill('')
    await editor.press('Enter')
    await wait('0 values', right)
    await wait('2 Not in Pasted list 2', result)
    await click('Undo', p.locator('.wf-tabs'))
    await wait('1 In both', result)
    await left.locator('.paste-more').click()
    await editor.pressSequentially('Carol')
    await right.locator('.paste-more').click()
    await p.getByLabel('Edit second list').waitFor()
    await editor.pressSequentially('Bob')
    await wait('3 In both', result)
    await result.getByText('Comparison', { exact: true }).click()
    await editor.waitFor({ state: 'hidden' })
    await wait('3 values', right)
    assert.equal(await result.locator('.close-comparison').count(), 0)
    await click('Close first list')
    await p.locator('.compare-offer').waitFor()
    await wait('Carol', left)
    assert.equal(await right.count(), 0)
    await click('Undo', p.locator('.wf-tabs'))
    await wait('3 In both', result)
    await click('Close second list')
    await p.locator('.compare-offer').waitFor()
    await click('Undo', p.locator('.wf-tabs'))
    await wait('3 In both', result)
    await click('Undo', p.locator('.wf-tabs'))
    await wait('2 In both', result)
    await click('Undo', p.locator('.wf-tabs'))
    await wait('1 In both', result)
    await click('1 Not in Pasted list 2', result)
    await wait('Bob', result)
    assert.equal(await result.locator('tbody tr').count(), 1)
    await p.reload()
    await wait('Bob', result)
    await p.evaluate(() => {
      window.showSaveFilePicker = async ({ suggestedName }) => {
        window.suggestedName = suggestedName
        return (await navigator.storage.getDirectory()).getFileHandle('scratch.csv', { create: true })
      }
    })
    assert.equal(
      await p
        .locator('.scratch-actions')
        .getByRole('button', { name: /^(Filter|Copy values)$/i })
        .count(),
      0,
    )
    await click('Download', result)
    await click('Download CSV', result)
    await p.waitForFunction(async () => {
      try {
        const handle = await (await navigator.storage.getDirectory()).getFileHandle('scratch.csv')
        return (await (await handle.getFile()).text()).trim() === 'Value,Flag\r\nBob,Not in Pasted list 2'
      } catch {
        return false
      }
    })
    assert.equal(await p.evaluate(() => window.suggestedName), 'Name vs Pasted list 2.csv')
    await p.setViewportSize({ width: 800, height: 800 })
    assert.ok((await result.boundingBox()).y < (await p.locator('.pane-0').boundingBox()).y)
    await p.setViewportSize({ width: 1440, height: 900 })
    await p.waitForFunction(() => document.querySelector('.pane-2').getBoundingClientRect().width > 300)
    await click('Comparison options', result)
    await click('Open in Workbook', result)
    await p.waitForURL('**/#/tables/**')
    await wait('Bob')
    await click('Clear all filters')
    await wait('Carol')
    await click('Scratchpad')
    await click('History (2)')
    await click('Open')
    await wait('Bob', result)
    await paste('one')
    await wait('one')
    await p.goBack()
    await wait('Bob', result)
    await p.getByLabel('Second list name').fill('Subscribers')
    await p.getByLabel('Second list name').press('Enter')
    await wait('Not in Subscribers', result)
    await click('Close first list')
    await p.locator('.compare-offer').waitFor()
    assert.equal(await p.getByLabel('Pasted name').inputValue(), 'Subscribers')
    await click('Undo', p.locator('.wf-tabs'))
    await wait('Not in Subscribers', result)
    await click('Download', result)
    await click('Download CSV', result)
    await p.waitForFunction(async () => {
      const handle = await (await navigator.storage.getDirectory()).getFileHandle('scratch.csv')
      return (await (await handle.getFile()).text()).includes('Bob,Not in Subscribers')
    })
    assert.equal(await p.evaluate(() => window.suggestedName), 'Name vs Subscribers.csv')
    await click('List options', p.locator('.pane-1'))
    await click('Replace list', p.locator('.pane-1'))
    await paste('z\tAlice\ny\tBob', '.scratch-second textarea')
    await p.getByLabel('Choose column').selectOption('1')
    await wait('2 In both', result)
    await click('Undo', p.locator('.wf-tabs'))
    await wait('Not in Subscribers', result)
    await paste('a\tb\n1\t2')
    await wait('2 rows · 2 columns')
    await p.locator('.column-label').nth(1).dblclick()
    await p.getByLabel('Header 2').fill('Discard')
    await p.getByLabel('Header 2').press('Escape')
    assert.equal(await p.locator('.column-label').nth(1).innerText(), 'B')
    await p.locator('.column-label').first().dblclick()
    await p.getByLabel('Header 1').fill('First')
    await p.getByLabel('Header 1').press('Enter')
    await wait('First')
    await p.locator('tbody td').nth(1).dblclick()
    await p.getByLabel('Edit First').fill('changed')
    await p.getByLabel('Edit First').press('Enter')
    await wait('changed')
    await p.keyboard.press('Control+z')
    await wait('a')
    for (let i = 0; i < 17; i++) {
      await paste('entry-' + i)
      await wait('entry-' + i)
    }
    await click('Undo', p.locator('.wf-tabs'))
    await wait('entry-15')
    await click('History (20)')
    assert.equal(await p.locator('.scratch-item').count(), 20)
    await wait('Pasted table 1')
    await p.reload()
    await wait('History (20)')
    await p.locator('.scratch-item').last().getByText('Open').click()
    await wait('001')
    await click('History (20)')
    await p.locator('.scratch-item').last().getByText('Delete').click()
    await wait('History (19)')
    p.once('dialog', (d) => d.accept())
    await click('Clear history')
    await wait('History (0)')
    await p.reload()
    await wait('History (0)')
    await click('Workbook')
    await wait('Carol')
    const values = Array.from({ length: 115 }, (_, i) => String(i).padStart(3, '0'))
    await paste(values.map((v) => v + '\t' + (v === '010' ? 'omit' : 'keep')).join('\n'))
    await wait('115 rows · 2 columns')
    await p.getByLabel('Search rows').fill('keep')
    await p.getByLabel('Column options for A').click()
    await click('Sort Z → A')
    await wait('114')
    await p.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (t) => {
            window.copied = t
          },
        },
      }),
    )
    await p.locator('.column-label').first().click()
    await p.keyboard.press('Control+c')
    await p.waitForFunction(() => !!window.copied)
    const copied = await p.evaluate(() => window.copied)
    assert.deepEqual(copied.split(/\r?\n/), values.filter((v) => v !== '010').reverse())
    await p.getByLabel('Column options for A').click()
    await click('Make list')
    await wait('114 values')
    await wait('114')
    await paste(copied)
    await wait('History (3)')
    await wait('114 values')
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await p.locator('.compare-offer').click()
    assert.equal(await second.evaluate((el) => el.getAnimations().length), 0)
    await paste('114\n001', '.scratch-second textarea')
    await wait('2 In both', result)
    assert.equal(await left.locator('.scratch-name').inputValue(), 'Pasted list 1')
    assert.equal(await right.locator('.scratch-name').inputValue(), 'Pasted list 2')
    await result.locator('.flag-cell.flag-0').first().click()
    await p.keyboard.press('Control+c')
    await p.waitForFunction(() => window.copied === 'In both')
    const box = left.locator('.paste-more')
    const { y, ...initialBounds } = await box.boundingBox()
    await left.locator('.grid').evaluate((el) => (el.scrollTop = el.scrollHeight))
    const { y: scrolledY, ...scrolledBounds } = await box.boundingBox()
    assert.deepEqual(scrolledBounds, initialBounds)
    // Chromium can round the grid row position by one layout unit after scrolling.
    assert.ok(Math.abs(scrolledY - y) <= 1 / 64)
    await click('Next', left)
    await wait('000', left)
    await box.click()
    assert.equal(await editor.inputValue(), copied.replace(/\r/g, '') + '\n')
    await editor.press('Escape')
    await click('Close second list')
    await p.locator('.compare-offer').waitFor()
    await paste('fast first')
    await paste('fast second')
    await wait('fast second')
    await click('Undo', p.locator('.wf-tabs'))
    await wait('fast first')
    await paste('ID\tPerson\n1\tBob\n2\tCarol')
    await click('Compare tables')
    await paste('bob\nZoe', '.scratch-second textarea')
    await p.locator('.tables').getByLabel('First matching column').selectOption('1')
    const comparisonInput = p.locator('.tables .pane-1')
    await comparisonInput.locator('td[data-status="match"]').filter({ hasText: 'bob' }).waitFor()
    assert.equal(await comparisonInput.getByLabel('Second matching column').locator('option').count(), 1)
    await click('Close second table')
    await click('Compare tables')
    await p.locator('.scratch-second').getByRole('checkbox').check()
    await p.getByLabel('Use saved table').selectOption({ label: 'Name vs Pasted list 2' })
    await p.locator('.tables').getByLabel('First matching column').selectOption('1')
    await comparisonInput.locator('td[data-status="match"]').filter({ hasText: 'Bob' }).waitFor()
    assert.deepEqual(await comparisonInput.locator('.column-label').allTextContents(), ['Value', 'Flag'])
    assert.equal(await comparisonInput.locator('tbody tr').count(), 3)
    assert.deepEqual(await p.locator('.pane-0 .column-label').allTextContents(), ['ID', 'Person'])
    await click('Close second table')
    await p.locator('.table-offer').waitFor()
    await paste('1\tApple\t3\tS\n2\tPear\t4\tM')
    await wait('Apple')
    await click('Compare tables')
    const useHeaders = p.locator('.scratch-second').getByRole('checkbox')
    assert.equal(await useHeaders.isChecked(), false)
    await paste('2\tPear\t4\tM\n1\tApple\t3\tS', '.scratch-second textarea')
    for (const [index, fruit] of ['Apple', 'Pear'].entries()) {
      const pane = p.locator('.tables .pane-' + index)
      await pane.locator('tbody tr:first-child td[data-status="match"]').filter({ hasText: fruit }).waitFor()
      assert.deepEqual(await pane.locator('.column-label').allTextContents(), ['A', 'B', 'C', 'D'])
      assert.equal(await pane.locator('tbody tr').count(), 2)
      const name = pane.locator('.scratch-name')
      assert.equal(await name.inputValue(), 'Pasted table ' + (index + 1))
      await name.focus()
      assert.ok(
        await name.evaluate((el) => {
          const style = getComputedStyle(el)
          return (
            style.outlineStyle === 'none' && style.borderColor !== 'rgba(0, 0, 0, 0)' && el.offsetWidth < 320
          )
        }),
      )
    }
    await click('Close first table')
    await p.locator('.table-offer').waitFor()
    await p.locator('.table-offer tbody tr:first-child').filter({ hasText: 'Pear' }).waitFor()
    await click('Close table')
    await wait('Paste a table')
    const extra = Array.from({ length: 105 }, (_, i) => '\n' + (10 + i) + '\tSame\tSame\tSame').join('')
    await paste('ID\tName\tPrice\tSize\n1\tApple\t3\tS\n2\tPear\t4\tM\n3\tPlum\t2\tL' + extra)
    await wait('109 rows · 4 columns')
    await click('Compare tables')
    await useHeaders.check()
    await paste(
      'SKU\tPrice\tName\tStock\n2\t5\tPear\t8\n1\t3\tApple\t2\n4\t2\tPeach\t7' + extra,
      '.scratch-second textarea',
    )
    const top = p.locator('.tables .pane-0')
    const bottom = p.locator('.tables .pane-1')
    await top.locator('td[data-status="different"]').waitFor()
    assert.equal(await p.locator('.scratch-pane').count(), 2)
    assert.equal((await top.boundingBox()).height, (await bottom.boundingBox()).height)
    assert.equal(await top.locator('td[data-status="different"]').innerText(), '4')
    assert.equal(await bottom.locator('td[data-status="different"]').innerText(), '5')
    for (const pane of [top, bottom]) {
      assert.equal(await pane.locator('td[data-status="missing"]').count(), 103)
      assert.equal(await pane.locator('td[data-status="match"]').count(), 296)
    }
    await bottom.locator('.grid').evaluate((el) => {
      el.scrollTop = 400
    })
    assert.equal(await top.locator('.grid').evaluate((el) => el.scrollTop), 0)
    await top.getByRole('searchbox').fill('Apple')
    await p.waitForFunction(() => document.querySelectorAll('.pane-0 tbody tr').length === 1)
    assert.equal(await bottom.locator('tbody tr').count(), 100)
    assert.equal(await bottom.locator('.grid').evaluate((el) => el.scrollTop), 400)
    await bottom.getByRole('searchbox').fill('Pear')
    await p.waitForFunction(() => document.querySelectorAll('.pane-1 tbody tr').length === 1)
    await top.getByLabel('First matching column').selectOption('1')
    await bottom.getByLabel('Second matching column').selectOption('2')
    await bottom.locator('td[data-status="match"]').filter({ hasText: 'Pear' }).waitFor()
    await click('Close second table')
    await p.locator('.table-offer').waitFor()
    await click('Compare tables')
    assert.equal(await p.getByLabel('First matching column').inputValue(), '0')
    await click('Cancel', p.locator('.scratch-second'))
    await paste('1\tApple\n2\tPear\n3\tPlum')
    await wait('3 rows · 2 columns')
    await click('Compare tables')
    await paste('1\tApple\n2\tPeach\n4\tGrape', '.scratch-second textarea')
    const pill = (name) => top.getByRole('button', { name, exact: true })
    async function checkRows(left, right) {
      for (const [pane, ids] of [
        [top, left],
        [bottom, right],
      ]) {
        await pane
          .locator('tbody tr')
          .nth(ids.length - 1)
          .waitFor()
        assert.deepEqual(await pane.locator('tbody tr td:nth-child(2)').allTextContents(), ids)
      }
    }
    await pill('Different').click()
    await checkRows(['2'], ['2'])
    await pill('Missing').click()
    await checkRows(['2', '3'], ['2', '4'])
    await pill('Different').click()
    await checkRows(['3'], ['4'])
    await pill('Missing').click()
    await checkRows(['1', '2', '3'], ['1', '2', '4'])
    await pill('Match').click()
    await checkRows(['1', '2'], ['1', '2'])
    await click('Close second table')
    await p.locator('.table-offer').waitFor()
    const narrow = '1\tApple\t3\tS\tYes\tRed'
    const wide = '1\tA much longer product name\t3\tS\tYes\tRed\tG\tH\tI\tJ\tK'
    for (const [first, second] of [
      [wide, narrow],
      [narrow, wide],
    ]) {
      await paste(first)
      await wait('1 rows · ' + first.split('\t').length + ' columns')
      await click('Compare tables')
      await paste(second, '.scratch-second textarea')
      for (const pane of [top, bottom]) await pane.locator('td[data-status="match"]').first().waitFor()
      for (const width of [1440, 1120]) {
        await p.setViewportSize({ width, height: 900 })
        await p.waitForFunction(() =>
          Array.from(document.querySelectorAll('.tables .scratch-pane')).every((pane) => {
            const right = (selector) => pane.querySelector(selector).getBoundingClientRect().right
            return Math.abs(right('.scratch-menus') - Math.min(right('.grid'), right('table'))) <= 2
          }),
        )
      }
      await p.setViewportSize({ width: 1440, height: 900 })
      const wider = first === wide ? top : bottom
      const colors = await wider
        .locator('thead th:not(:first-child)')
        .evaluateAll((headers) => headers.map((header) => getComputedStyle(header).backgroundColor))
      assert.equal(new Set(colors).size, 1)
      assert.equal(await wider.locator('td[data-status="missing"]').count(), 5)
      const [a, b] = await p
        .locator('.tables table')
        .evaluateAll((tables) =>
          tables.map((table) =>
            Array.from(table.rows[0].cells, (cell) => cell.getBoundingClientRect().right),
          ),
        )
      assert.equal(a.length, first.split('\t').length + 1)
      assert.equal(b.length, second.split('\t').length + 1)
      for (let i = 0; i <= 6; i++) assert.ok(Math.abs(a[i] - b[i]) < 1, 'Misaligned column ' + i)
      await click('Close second table')
      await p.locator('.table-offer').waitFor()
    }
    assert.deepEqual(errors, [])
    console.log('Scratchpad paste, history, comparison, download, Workbook copy and column extraction passed')
  } catch (e) {
    console.log(p.url(), await p.locator('body').innerText())
    throw e
  }
})
