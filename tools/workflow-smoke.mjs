import { browserTest } from './browser.mjs'
import { fixture } from './fixtures.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const guide = await readFile('public/workflow_guide.md', 'utf8')
const examples = [...guide.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1])
const file = (name, contents) => ({
  name,
  buffer: Buffer.from(contents),
  mimeType: 'application/octet-stream',
})
await browserTest('dist', async (p) => {
  p.setDefaultTimeout(6000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('dialog', (d) => d.accept())
  const click = (name) => p.getByRole('button', { name, exact: true }).first().click()
  const tab = (name) => p.locator('nav').getByRole('button', { name, exact: true }).click()
  const visible = (text) => p.getByText(text, { exact: true }).first().waitFor()
  const install = (...files) => p.locator('input[type=file]').first().setInputFiles(files)
  const capture = async (name) => {
    if (process.env.WORKFLOW_SCREENSHOTS) await p.screenshot({ path: '/tmp/st-' + name + '.png' })
  }
  await visible('Available offline')
  await click('Custom Workflows')
  await install(
    file('codes.ts', examples[2]),
    file('example.ts', examples[0]),
    file('reconcile.ts', examples[1]),
    ...['Four', 'Five', 'Six'].map((n) =>
      file(n + '.ts', examples[0].replace('Find readings', n).replace("id: 'reading'", "id: '" + n + "'")),
    ),
  )
  await visible('Five')
  assert.equal(await p.locator('aside').getByText('Six').count(), 0)
  await click('Check codes')
  await click('Unpin from sidebar')
  await click('Custom Workflows')
  await install(file('codes.ts', examples[2]))
  await visible('Pin to sidebar')
  await click('Pin to sidebar')
  await click('Settings')
  const forget = p.locator('.wf-settings button[title="forget workflow"]')
  assert.equal(await forget.count(), 6)
  assert.equal(
    await p
      .locator('.wf-settings .line')
      .filter({ hasText: 'Compare CSVs' })
      .getByTitle('forget workflow')
      .count(),
    0,
  )
  await click('Move Check codes up')
  await p.getByRole('switch').check()
  await click('Workbook')
  await visible('Open a table')
  await p.reload()
  await visible('Check codes')
  await p.locator('.app[data-theme=dark]').waitFor()
  const buttons = await p.locator('aside button').allTextContents()
  assert.deepEqual(buttons, [
    'Workbook',
    'Scratchpad',
    'Closed sheets',
    'Compare lists',
    'Drop duplicates',
    'Compare CSVs',
    'Find readings',
    'Over limit',
    'Four',
    'Check codes',
    'Five',
    'Custom Workflows',
    'Storage',
    'About',
    'Settings',
  ])
  await click('Check codes')
  await p.getByPlaceholder('Paste here').fill('A-1 A_1 B-2 invalid')
  await visible('1 ignored')
  await tab('Sources')
  await tab('Run')
  await capture('inputs')
  await click('Run workflow')
  await visible('A-1')
  assert.deepEqual(await p.locator('.wf-metrics strong').allTextContents(), ['2', '1', '1'])
  await capture('results')
  await tab('Missing (1)')
  await visible('B-2')
  assert.match(p.url(), /\/outputs\//)
  await p.goBack()
  await visible('A-1')
  await p.goForward()
  await visible('B-2')
  await click('Run workflow')
  await visible('History (2)')
  await visible('A-1')
  await tab('History (2)')
  await click('Open run')
  await visible('A-1')
  await click('Settings')
  await click('View history')
  await click('Open run')
  await visible('A-1')
  await click('Find readings')
  await tab('Sources')
  const upload = (action, name, contents) =>
    p.getByLabel(action, { exact: true }).setInputFiles(file(name, contents))
  await upload('Add file for Stations', 'weather.csv', 'station,reading\nHill,19')
  await visible('Ready')
  await click('Over limit')
  await tab('Sources')
  await visible('weather.csv')
  await capture('sources')
  await click('Find readings')
  await tab('Sources')
  await upload('Replace for Stations', 'wrong.csv', 'station\nHill')
  await p.getByText(/Source unchanged/).waitFor()
  await click('Dismiss')
  await upload('Replace for Stations', 'next.csv', 'station,reading\nHill,30')
  await p.locator('[role=status]').waitFor({ state: 'hidden' })
  await click('Over limit')
  await tab('Sources')
  assert.equal(await p.locator('.wf-sources tbody td').nth(1).innerText(), 'next.csv')
  await click('Find readings')
  await tab('Sources')
  await upload('Replace for Stations', 'private.csv', 'station,reading\nHill,77')
  await p.locator('[role=status]').waitFor({ state: 'hidden' })
  await tab('Run')
  await click('Run workflow')
  await visible('77')
  await click('Over limit')
  await tab('Sources')
  await visible('private.csv')
  await click('Settings')
  await p.getByRole('switch').click()
  for (const format of ['xlsx', 'ods']) {
    await click('Custom Workflows')
    await p
      .locator('.wf-picker button')
      .filter({ hasText: format === 'xlsx' ? 'Four' : 'Six' })
      .click()
    await tab('Sources')
    await upload('Add file for Stations', 'sample.' + format, fixture(format))
    await click('Create snapshot')
    await p.locator('.snapshot').waitFor({ state: 'hidden' })
    await visible('Missing 2 columns')
    assert.match(await p.locator('.wf-sources tbody td').nth(1).innerText(), new RegExp(format))
  }
  await capture('light')
  await click('Five')
  await tab('Sources')
  await p.locator('.wf-sources tr[data-role]').evaluate((row) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['station,reading\nHill,50'], 'drop.csv'))
    row.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
  })
  await visible('Ready')
  await tab('Run')
  await click('Run workflow')
  await visible('50')
  await click('Custom Workflows')
  await install(
    file(
      'grouped.ts',
      examples[2]
        .replace('Check codes', 'Grouped')
        .replace("ctx.output('Matches')", "ctx.output('Matches',{group:'Batch A'})")
        .replace("ctx.output('Missing')", "ctx.output('Missing',{group:'Batch B'})")
        .replace(/^ +ctx.kpi.*$/gm, ''),
    ),
  )
  await p.getByPlaceholder('Paste here').fill('A-1 B-2')
  await click('Run workflow')
  await visible('A-1')
  await click('Batch B')
  await visible('B-2')
  assert.equal(await p.locator('.wf-metrics').count(), 0)
  assert.equal(await p.locator('aside').getByText('Grouped').count(), 0)
  await click('Custom Workflows')
  await install(
    file(
      'columns.ts',
      `import {defineWorkflow} from 'darttables'
    export default defineWorkflow({id:'columns',name:'Pick columns',tests:[()=>{}],
      sources:{data:{columns:[]}},inputs:[{name:'column',label:'Column',kind:'select',required:true,sourceColumns:'data'}],
      outputs:{tables:{}},async run(ctx){ctx.kpi('Rows',ctx.src.data.rowCount)}
    })`,
    ),
  )
  await tab('Sources')
  await upload('Add file for data', 'independent.csv', 'station,reading\nHill,50')
  await visible('Ready')
  await tab('Run')
  await p.locator('select').selectOption({ label: 'reading' })
  await click('Run workflow')
  await visible('This run made no output tables.')
  await tab('Sources')
  await upload('Replace for data', 'revised.csv', 'station,value\nHill,10')
  await p.locator('[role=status]').waitFor({ state: 'hidden' })
  await tab('Run')
  await visible('Column is required')
  assert.equal(await p.getByRole('button', { name: 'Run workflow' }).isDisabled(), true)
  await click('Settings')
  await click('Forget workflow Six')
  await click('Forget workflow Five')
  await p.locator('.wf-forget:disabled').first().waitFor({ state: 'hidden' })
  await p.reload()
  await visible('Workflow sidebar')
  for (const name of ['Five', 'Six']) {
    assert.equal(await p.locator('.wf-settings, aside').getByText(name, { exact: true }).count(), 0)
  }
  await click('Custom Workflows')
  assert.equal(
    await p
      .locator('.wf-picker strong')
      .filter({ hasText: /^(Five|Six)$/ })
      .count(),
    0,
  )
  assert.deepEqual(errors, [])
  console.log('Workflow pins, paste, tabs, history, shared sources and workbook imports passed')
})
