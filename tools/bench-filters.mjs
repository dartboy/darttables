import { browserTest, clickControl } from './browser.mjs'
import { mkdtemp, open, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const count = Number(process.env.FILTER_ROWS || 10000000)
assert(Number.isSafeInteger(count) && count >= 50000 && count % 10000 === 0)
const dir = await mkdtemp(join(tmpdir(), 'filters-'))
const csv = join(dir, 'filters.csv')
try {
  const file = await open(csv, 'w')
  try {
    await file.write('Status,Code,Description\n')
    for (let i = 0; i < count; i += 10000) {
      let block = ''
      for (let j = i; j < i + 10000; j++)
        block +=
          'S' +
          String(j % 20).padStart(2, '0') +
          ',C' +
          String(j).padStart(8, '0') +
          ',' +
          'x'.repeat(85) +
          '\n'
      await file.write(block)
    }
  } finally {
    await file.close()
  }
  await browserTest('dist', async (p) => {
    p.setDefaultTimeout(180000)
    p.on('console', (m) => {
      if (m.type() === 'warning') console.warn(m.text())
    })
    await p.getByText('Available offline').waitFor()
    const ready = () =>
      p
        .locator('.viewer-tools .row-count:not([data-loading])')
        .filter({ hasText: count.toLocaleString() + ' rows' })
        .first()
        .waitFor()
    await p.locator('#files').setInputFiles(csv)
    await ready()
    console.log(count, await p.evaluate(() => navigator.userAgent))
    const close = () => p.keyboard.press('Escape')
    async function time(label, control, value, search = false) {
      const ms = await control.evaluate(
        async (el, { value, search }) => {
          const t = performance.now()
          if (search) {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value)
            el.dispatchEvent(new Event('input', { bubbles: true }))
          } else el.click()
          await new Promise(requestAnimationFrame)
          while (
            (search && document.querySelectorAll('dialog .choices input').length !== 1) ||
            !document.querySelector('dialog .choices input[aria-label="' + value + '"]')
          ) {
            if (performance.now() - t > 120000 || document.querySelector('dialog [role=alert]'))
              throw Error(document.querySelector('dialog')?.innerText || value)
            await new Promise(requestAnimationFrame)
          }
          return Math.round(performance.now() - t)
        },
        { value, search },
      )
      console.log(label, ms, 'ms')
    }
    async function popup(name, label) {
      await clickControl(p, 'Column options for ' + name)
      await time(
        label,
        p.getByRole('button', { name: 'Filter…', exact: true }).first(),
        name === 'Status' ? 'S19' : 'C00000199',
      )
      if (name === 'Status')
        assert.equal(
          await p.locator('dialog .choices label small').first().innerText(),
          (count / 20).toLocaleString(),
        )
    }
    await popup('Status', 'cold status')
    await close()
    await popup('Status', 'warm status')
    await time('search including debounce', p.getByRole('dialog').getByRole('searchbox'), 'S17', true)
    await close()
    await popup('Code', 'cold code')
    await time('page 2', p.getByRole('button', { name: 'Show more values' }), 'C00000399')
    assert.equal(await p.locator('dialog .choices input').count(), 400)
    await close()
    await popup('Code', 'warm code')
    await close()
    await p.reload()
    await ready()
    await popup('Status', 'reloaded status')
    await close()
    await popup('Code', 'reloaded code')
    const input = p.getByRole('dialog').getByRole('searchbox')
    const last = 'C' + String(count - 1).padStart(8, '0')
    const prefix = last.slice(0, -2)
    const start = performance.now()
    await input.fill(prefix)
    await p.locator('dialog .choices input').nth(99).waitFor()
    assert.equal(await p.locator('dialog .choices input').count(), 100)
    console.log('contains, last 100 codes', Math.round(performance.now() - start), 'ms')
    await time('narrow to one code', input, last, true)
    // Observe the actual worker response so stale UI suppression alone cannot pass.
    await p.evaluate(() => {
      const post = Worker.prototype.postMessage
      Worker.prototype.postMessage = function (job, ...args) {
        if (job.search === 'missing') {
          window.started = true
          this.addEventListener(
            'message',
            ({ data }) => {
              window.stopped = data.error || 'completed'
            },
            { once: true },
          )
        }
        return post.call(this, job, ...args)
      }
    })
    await input.fill('missing')
    await p.waitForFunction(() => window.started)
    const replacement = performance.now()
    await p.getByRole('button', { name: 'Exact', exact: true }).evaluate((el) => el.click())
    await time('exact code after replacement', input, 'C00000123', true)
    console.log('replace running search including click', Math.round(performance.now() - replacement), 'ms')
    const stopped = await p.evaluate(() => window.stopped)
    console.log('obsolete query', stopped)
    if (count >= 1000000) assert.match(stopped, /interrupt/i)
    await time('exact last code', input, last, true)
  })
} finally {
  await rm(dir, { recursive: true, force: true })
}
