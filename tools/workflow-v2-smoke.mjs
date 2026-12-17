import { browserTest, clickControl } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const guide = await readFile('dist/workflow_guide.md', 'utf8')
const example = [...guide.matchAll(/```ts\n([\s\S]*?)```/g)][3][1]
await browserTest('dist', async (p) => {
  p.setDefaultTimeout(8000)
  p.on('dialog', (d) => d.accept())
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const click = (name) => clickControl(p, name)
  const visible = (text) => p.getByText(text, { exact: true }).first().waitFor()
  const file = (name, text) => ({ name, buffer: Buffer.from(text), mimeType: 'text/plain' })
  const install = async (name, code) => {
    await click('Custom Workflows')
    await p.locator('input[type=file]').first().setInputFiles(file(name, code))
  }
  const upload = async (action, name, data) => {
    await p.getByLabel(action, { exact: true }).setInputFiles(file(name, data))
    await visible(name)
  }
  try {
    await visible('Available offline')
    await install('compare-csv.ts', example)
    await upload('Add file for Left', 'left.csv', 'ID,Name\n01,A\n01,B\n02,C')
    await click('Compare CSV exports')
    await upload('Add file for Right', 'right.csv', 'Name,ID\nD,01\nE,03')
    await click('Run')
    const match = p.getByRole('group', { name: 'Match on' })
    await match.getByLabel('Name').uncheck()
    await click('Run workflow')
    await visible('Unique (3)')
    await visible('B')
    await click('In both (1)')
    await visible('Duplicate')
    await visible('A')
    assert.equal(await p.locator('.wf-setup').count(), 0)
    await p.reload()
    await visible('Configure setup')
    assert.equal(await p.locator('.wf-setup').count(), 0)
    await click('Configure setup')
    assert.equal(await match.getByLabel('Name').isChecked(), false)
    await upload('Replace for Left', 'second.csv', 'ID,Name\n01,A\n01,B\n02,C')
    await click('Run')
    assert.equal(await p.locator('.wf-setup').count(), 0)
    await p.getByLabel('Keep first occurrence per key').check()
    await click('Run workflow')
    await visible('Unique (2)')
    await click('Configure setup')
    await upload('Replace for Left', 'third.csv', 'ID,Name,Region\n01,A,US')
    await click('Run')
    await match.waitFor()
    await click('Run workflow')
    await p.getByText(/Use files with the same/).waitFor()
    await click('Dismiss')
    await match.waitFor()
    await click('Sources')
    await upload('Replace for Right', 'fourth.csv', 'ID,Name,Region\n01,A,US')
    await click('Run')
    assert.equal(await match.getByLabel('Region').isChecked(), true)
    assert.equal(await match.getByLabel('Name').isChecked(), false)
    await click('Run workflow')
    await visible('Unique (0)')
    await install(
      'table.ts',
      `import {defineWorkflow,tableInput,text,textarea,month,select,number,checkboxList} from 'darttables'
      export default defineWorkflow({api:2,id:'table',name:'Table check',sources:{},tests:[()=>{}],
      inputs:[tableInput('orders','Orders',{maxWidth:510,required:true}),text('city','City',{help:'Enter the city where the order will be delivered, including any applicable district.'}),textarea('notes','Notes'),month('when','Date',{default:'current'}),
        select('mode','Mode',{options:['a','b'],default:'a'}),number('n','Count',{default:0}),checkboxList('tags','Tags',{options:'ABCDEFGHIJKX'.split(''),default:['X']})],
      outputs:{tables:{Echo:{columns:['Code','Value']}}},
      async run(ctx){
        const t=ctx.tables.orders, out=ctx.output('Echo')
        if(ctx.params.tags.join()!=='X'||ctx.params.n!==0||ctx.params.mode!=='a'||!ctx.params.when)throw Error('Bad defaults')
        if(ctx.db.get('select count('+t.field('Code')+') as n from '+t.table).n!==t.rowCount)throw Error('Incorrect count')
        for await(const row of t.rows())await out.row(row)
      }})`,
    )
    const box = p.getByPlaceholder('Paste table here')
    const help = p.getByText(/Enter the city where/)
    await help.waitFor()
    await help.evaluate((el) => {
      const width = el.parentElement.offsetWidth
      el.style.display = 'none'
      const withoutHelp = el.parentElement.offsetWidth
      el.style.display = ''
      if (width !== withoutHelp || el.scrollWidth > el.clientWidth) throw Error('Help should fit the field')
    })
    const tags = p.getByRole('group', { name: 'Tags' })
    await tags.evaluate((group) => {
      const [first, second] = group.querySelectorAll('label')
      const list = first.parentElement
      if (first.offsetLeft === second.offsetLeft || list.scrollHeight > list.clientHeight)
        throw Error('Expected multiple columns without scrolling')
    })
    await box.evaluate((el) => {
      const data = new DataTransfer()
      data.setData(
        'text/plain',
        'Code\tValue\tExtra column one\tExtra column two\tExtra column three\tExtra column four\n001\tA\n002\tB',
      )
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    const grid = p.locator('.wf-table')
    const cell = (text) => grid.getByText(text, { exact: true })
    await cell('A').dblclick()
    await grid.locator('td input').fill('Edited')
    await grid.locator('td input').press('Enter')
    await cell('Edited').waitFor()
    await cell('Edited').click()
    await p.keyboard.press('Control+z')
    await cell('A').waitFor()
    await p.keyboard.press('Control+y')
    await cell('Edited').waitFor()
    await click('Table options')
    const header = p.getByLabel('First row contains headers')
    await header.click()
    await grid.locator('td').getByText('Code', { exact: true }).waitFor()
    await click('Table options')
    await header.click()
    await click('Column options for Code')
    await click('Filter…')
    await p.getByRole('dialog').getByRole('checkbox', { name: '002', exact: true }).check()
    await click('Apply')
    await cell('001').waitFor({ state: 'hidden' })
    await click('Run workflow')
    const output = p.locator('.wf-results')
    await output.getByText('Edited', { exact: true }).waitFor()
    assert.deepEqual(await output.locator('tbody tr td:nth-child(2)').allTextContents(), ['001', '002'])
    await p.reload()
    await cell('002').waitFor()
    assert.equal(await grid.evaluate((el) => el.offsetWidth <= 510), true)
    await click('Storage')
    await p.evaluate(() => {
      window.showSaveFilePicker = async () =>
        (await navigator.storage.getDirectory()).getFileHandle('workflow.stb', { create: true })
    })
    await click('Save backup')
    await p.locator('[role=status]').waitFor({ state: 'hidden' })
    const archive = await p.evaluate(async () => {
      const root = await navigator.storage.getDirectory()
      const f = await (await root.getFileHandle('workflow.stb')).getFile()
      return Array.from(new Uint8Array(await f.arrayBuffer()))
    })
    await p.locator('input[type=file]').setInputFiles(file('restore.stb', Buffer.from(archive)))
    await p.waitForURL((url) => !url.hash)
    await click('Table check')
    await cell('002').waitFor()
    await click('Run workflow')
    await visible('History (2)')
    await output.getByText('Edited', { exact: true }).waitFor()
    await p.setViewportSize({ width: 375, height: 720 })
    assert.equal(await grid.evaluate((el) => el.offsetWidth <= innerWidth), true)
    await click('Replace table')
    await box.waitFor()
    assert.ok(await box.evaluate((el) => el === document.activeElement))
    await p.reload()
    await box.waitFor()
    assert.deepEqual(errors, [])
    console.log('Workflow guide comparison, setup, header changes and editable table checks passed')
  } catch (e) {
    console.log((await p.locator('body').innerText()).slice(-1200))
    throw e
  }
})
