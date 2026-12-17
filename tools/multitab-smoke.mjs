import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { browserTest } from './browser.mjs'

const guide = await readFile('public/workflow_guide.md', 'utf8')
const codes = [...guide.matchAll(/```ts\n([\s\S]*?)```/g)][2][1]
  .replace('defineWorkflow, pasteList', 'defineWorkflow, pasteList, checkbox')
  .replace('sources: {},', "sources: {}, setup: [checkbox('extra', 'Extra option')],")

await browserTest('dist', async (a) => {
  const b = await a.context().newPage()
  const errors = []
  for (const page of [a, b]) {
    page.setDefaultTimeout(8000)
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('dialog', (dialog) => dialog.accept())
  }
  const click = (page, name) => page.getByRole('button', { name, exact: true }).first().click()
  const see = (page, text) => page.getByText(text, { exact: true }).first().waitFor()
  const run = async (page, input) => {
    const before = page.url()
    await page.getByPlaceholder('Paste here').fill(input)
    await click(page, 'Run workflow')
    await page.waitForURL((url) => url.href !== before && url.pathname === '/' && url.hash.includes('/runs/'))
    await see(page, 'A-1')
    return page.url()
  }

  await click(a, 'Custom Workflows')
  await a
    .locator('input[type=file]')
    .first()
    .setInputFiles(
      ['First', 'Second'].map((name) => ({
        name: name + '.ts',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from(codes.replace('Check codes', name).replace("id: 'codes'", "id: '" + name + "'")),
      })),
    )
  await click(a, 'First')
  // Model a job's output directory before the run has been saved.
  const staging = await a.evaluate(async () => {
    const tables = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle('tables', { create: true })
    const id = crypto.randomUUID()
    await tables.getDirectoryHandle(id, { create: true })
    return id
  })
  const exists = () =>
    b.evaluate(async (id) => {
      const tables = await (await navigator.storage.getDirectory()).getDirectoryHandle('tables')
      return (await Array.fromAsync(tables.keys())).includes(id)
    }, staging)
  await b.goto(a.url())
  await see(b, 'History (0)')
  assert.equal(await exists(), true)

  const urls = await Promise.all([run(a, 'A-1'), run(b, 'A-1 B-2')])
  assert.notEqual(...urls)
  await b.reload()
  await see(b, 'History (2)')
  const link = await run(a, 'A-1 C-3')
  await b.goto(link)
  await see(b, 'History (3)')
  await see(b, 'Missing (1)')
  assert.equal(b.url(), link)
  await b.reload()
  await see(b, 'History (3)')
  await run(b, 'A-1 D-4')
  await see(b, 'History (4)')

  await click(b, 'Second')
  await click(a, 'Configure setup')
  await a.getByLabel('Extra option').check()
  await click(a, 'Run')
  await b.getByLabel('Extra option').check()
  const [latest] = await Promise.all([run(a, 'A-1 E-5 F-6'), run(b, 'A-1')])
  await see(b, 'History (1)')
  await click(b, 'First')
  await see(b, 'History (5)')
  await see(b, 'Missing (2)')
  await click(b, 'History (5)')
  await click(b, 'Open run')
  assert.equal(b.url(), latest)
  await see(b, 'A-1')
  await click(b, 'Settings')
  await click(b, 'Delete history')
  await b.getByText(/Close other DartTables tabs/).waitFor()
  await click(b, 'Dismiss')
  await click(b, 'Storage')
  await click(b, 'Clear local data')
  await b.getByText(/Close other DartTables tabs/).waitFor()
  await click(b, 'Dismiss')
  await b.locator('input[type=file]').setInputFiles({
    name: 'unused.stb',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('Restore should be blocked before reading this file'),
  })
  await b.getByText(/Close other DartTables tabs/).waitFor()
  await click(b, 'Dismiss')
  await click(b, 'Settings')
  await click(b, 'View history')
  await b.locator('.wf-history').nth(5).waitFor()
  assert.equal(await b.locator('.wf-history').count(), 6)
  await a.close()
  await click(b, 'Second')
  await run(b, 'A-1')
  await b.reload()
  await see(b, 'History (2)')
  assert.equal(await exists(), false)
  await see(b, 'A-1')
  for (const name of ['First', 'Second']) {
    await click(b, name)
    await click(b, 'Configure setup')
    assert.ok(await b.getByLabel('Extra option').isChecked())
  }
  assert.deepEqual(errors, [])
  console.log('Shared workflow history, independent tabs and startup cleanup passed')
})
