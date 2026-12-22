import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { browserTest, clickControl } from './browser.mjs'
import { fixture } from './fixtures.mjs'

const guide = await readFile('public/workflow_guide.md', 'utf8')
const workflow = guide
  .split('```ts')[1]
  .split('```')[0]
  .replace('sources: {', 'sources: { second: {columns: []}, third: {columns: []}, fourth: {columns: []},')
const file = (name, data) => ({ name, buffer: Buffer.from(data), mimeType: 'application/octet-stream' })
await browserTest('dist', async (p) => {
  p.setDefaultTimeout(8000)
  const errors = []
  p.on('dialog', (d) => d.accept())
  p.on('pageerror', (e) => errors.push(e.message))
  await p.getByText('Available offline').waitFor()
  await clickControl(p, 'Custom Workflows')
  await p.locator('input[type=file]').first().setInputFiles(file('queue.ts', workflow))
  const row = (role) => p.locator('tr[data-role="' + role + '"]')
  const upload = async (role, name, data = 'station,reading\nHill,19') => {
    const input = row(role).locator('input')
    await input.waitFor({ state: 'attached' }).catch(async (e) => {
      console.log(await p.locator('body').innerText())
      throw e
    })
    assert.equal(await input.isEnabled(), true)
    await input.setInputFiles(file(name, data))
  }
  // Hold two workers at different progress counts without relying on file size or CPU speed.
  await p.evaluate(() => {
    const post = Worker.prototype.postMessage
    window.started = []
    Worker.prototype.postMessage = function (message, ...rest) {
      if (message.action === 'import' && message.file) {
        const name = message.file.name
        window.started.push(name)
        if (name.startsWith('hold')) {
          this.onmessage({ data: { progress: 'Loading', count: window.started.length * 10 } })
          return
        }
      }
      return post.call(this, message, ...rest)
    }
  })
  await upload('stations', 'hold.csv')
  await row('stations').getByText('10').waitFor()
  await upload('second', 'hold.tsv')
  await row('second').getByText('20').waitFor()
  await upload('third', 'skip.csv')
  await upload('fourth', 'next.csv')
  for (const role of ['third', 'fourth']) await row(role).getByText('Queued').waitFor()
  await row('third').getByRole('button').click()
  await upload('third', 'last.csv')
  await row('third').getByText('Queued').waitFor()
  assert.deepEqual(await p.evaluate(() => window.started), ['hold.csv', 'hold.tsv'])
  await row('stations').getByRole('button').click()
  await row('fourth').getByText('Ready').waitFor()
  await row('third').getByText('Ready').waitFor()
  assert.deepEqual(await p.evaluate(() => window.started), ['hold.csv', 'hold.tsv', 'next.csv', 'last.csv'])
  assert.equal(await row('second').getByRole('status').innerText(), '20')
  await row('second').getByRole('button').click()
  await upload('stations', 'first.xlsx', fixture('xlsx'))
  await p.getByRole('button', { name: 'Create snapshot' }).waitFor()
  await upload('second', 'second.ods', fixture('ods'))
  await row('second').getByText('Waiting for worksheet').waitFor()
  assert.equal(await p.locator('.snapshot').count(), 1)
  await row('stations').getByRole('button').click()
  await p.getByRole('button', { name: 'Create snapshot' }).click()
  await row('second').getByText('Ready').waitFor()
  assert.match(await row('second').innerText(), /second.ods/)
  await upload('stations', 'ready.csv')
  await row('stations').getByText('Ready').waitFor()
  await upload('stations', 'hold-replacement.csv')
  await row('stations').getByText('Loading…').waitFor()
  await clickControl(p, 'Run')
  assert.equal(await p.getByRole('button', { name: 'Run workflow' }).isDisabled(), true)
  await clickControl(p, 'Sources')
  await row('stations').getByRole('button').click()
  await row('stations').getByText('ready.csv').waitFor()
  await clickControl(p, 'Run')
  assert.equal(await p.getByRole('button', { name: 'Run workflow' }).isEnabled(), true)
  assert.deepEqual(errors, [])
  console.log(
    'Workflow source concurrency, progress, cancellation, queue order and worksheet selection passed',
  )
})
