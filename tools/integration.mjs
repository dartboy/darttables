import { browserTest } from './browser.mjs'
import assert from 'node:assert/strict'
const code = `import {defineWorkflow} from 'darttables'
const roles=['a','b','c','d','e']
const refs=(s)=>s.key('ref')
export default defineWorkflow({
 id:'five',name:'Five sources',api:0,
 tests:[()=>{if(roles.length!==5)throw Error('Expected five sources')}],
 sources:Object.fromEntries(roles.map(r=>[r,{label:r,columns:['ref'],keys:{ref:['ref']}}])),
 outputs:{tables:{Totals:{columns:['Total']}}},
 async run(ctx){
   ctx.step(0)
   const [first,...rest]=roles.map(r=>ctx.src[r])
   const join=rest.map(s=>' JOIN '+s.table+' ON '+first.table+'.'+refs(first)+'='+s.table+'.'+refs(s)).join('')
   const row=ctx.db.get('SELECT count(*) AS n FROM '+first.table+join)
   await ctx.output('Totals').row([row.n])
 }
})`
export async function integration(files, n) {
  await browserTest('dist', async (page) => {
    const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
    page.setDefaultTimeout(15000)
    page.on('dialog', (d) => d.accept())
    page.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text().slice(0, 100))
    })
    await page.getByText('Available offline').waitFor()
    await page.context().setOffline(true)
    const input = () => page.locator('input[type=file]').first()
    const wait = async (locator) => {
      await locator.or(page.locator('[role=alert]')).first().waitFor({ timeout: 600000 })
      if (await page.locator('[role=alert]').count())
        throw Error(await page.locator('[role=alert]').first().innerText())
    }
    await input().setInputFiles({
      name: 'aux.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('x,y\nindependent,1'),
    })
    await wait(page.getByText('independent'))
    await click('Settings')
    await click('Manage sources')
    for (const [i, file] of files.entries()) {
      const start = Date.now()
      await input().setInputFiles(file)
      await wait(page.getByText('Open in Viewer').nth(i))
      console.log('source', i, 'ms', Date.now() - start)
    }
    await page.reload()
    await click('Custom Workflows')
    await input().setInputFiles({ name: 'five.ts', mimeType: 'text/plain', buffer: Buffer.from(code) })
    await wait(page.getByText('Run workflow', { exact: true }))
    await page.locator('.wf-tabs').getByText('Sources').click()
    for (let i = 0; i < 5; i++)
      await page
        .locator('select')
        .nth(i)
        .selectOption({ label: 'source' + i + '.csv' })
    await page.locator('.wf-tabs').getByText('Run', { exact: true }).click()
    for (let j = 0; j < 2; j++) {
      const start = Date.now()
      await click('Run workflow')
      if (j === 0) {
        await click('Workbook')
        await page.getByText('independent').waitFor()
        console.log('unrelated read ms', Date.now() - start)
        await click('Settings')
        await click('View history')
      }
      if (j === 1) {
        await click('Settings')
        await click('View history')
      }
      await wait(page.getByRole('button', { name: 'Open run' }).nth(j))
      console.log('run', j, 'ms', Date.now() - start, await page.evaluate(() => navigator.storage.estimate()))
      await click('Open run')
      await page.locator('tbody tr').first().waitFor()
      assert.equal(await page.locator('tbody tr').first().locator('td').last().textContent(), String(n - 8))
      if (j === 0) {
        await click('Custom Workflows')
        await click('Five sources')
        await page.getByText('Run workflow', { exact: true }).waitFor()
      }
    }
  })
}
