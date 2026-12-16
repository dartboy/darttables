import { browserTest } from './browser.mjs'
import { fixture } from './fixtures.mjs'
import { execFileSync } from 'node:child_process'
// Sum resident memory of the temporary Chrome process tree, including workers.
// Shared pages can be counted more than once. Do not include the Node fixture generator.
function memory() {
  const descendants = new Set([process.pid])
  const list = execFileSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number))
  let previous = 0
  while (previous !== descendants.size) {
    previous = descendants.size
    for (const [pid, parent] of list) if (descendants.has(parent)) descendants.add(pid)
  }
  return Math.round(
    list.reduce((sum, [id, , kb]) => sum + (id !== process.pid && descendants.has(id) ? kb : 0), 0) / 1024,
  )
}
for (const format of ['xlsx', 'ods']) {
  const buffer = Buffer.from(fixture(format, true))
  await browserTest('dist', async (p) => {
    p.on('dialog', (d) => d.accept())
    await p.getByText('Available offline').waitFor()
    await p.evaluate(() => {
      const input = document.createElement('input')
      input.type = 'file'
      input.id = 'fixture'
      input.hidden = true
      document.body.append(input)
    })
    await p
      .locator('#fixture')
      .setInputFiles({ name: 'bench.' + format, buffer, mimeType: 'application/octet-stream' })
    const timings = [],
      baseline = memory()
    let peak = baseline
    const timer = setInterval(() => {
      peak = Math.max(peak, memory())
    }, 100)
    try {
      for (let i = 0; i < 10; i++) {
        const elapsed = await p.evaluate(async () => {
          const dt = new DataTransfer()
          dt.items.add(document.querySelector('#fixture').files[0])
          const start = performance.now()
          document
            .querySelector('.app')
            .dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }))
          while (
            document.querySelector('[data-cell="A2"]')?.textContent !== 'Nick' ||
            !document.querySelector('[data-cell="B10"]')?.textContent
          ) {
            const err = document.querySelector('[role=alert]')
            if (err || performance.now() - start > 15000) throw Error(err?.textContent || 'No readable data')
            await new Promise(requestAnimationFrame)
          }
          await new Promise(requestAnimationFrame)
          return Math.round(performance.now() - start)
        })
        timings.push(elapsed)
        await p.getByTitle('Close workbook').click()
        await p.locator('[role=grid]').waitFor({ state: 'detached' })
      }
    } finally {
      clearInterval(timer)
    }
    const sorted = timings.toSorted((a, b) => a - b)
    console.log({
      format,
      bytes: buffer.length,
      timings,
      medianMs: (sorted[4] + sorted[5]) / 2,
      over2s: timings.filter((t) => t > 2000),
      baselineMiB: baseline,
      peakMiB: peak,
    })
  })
}
