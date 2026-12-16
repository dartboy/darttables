import { job } from '../src/jobs.js'
import code from '../src/compare.ts?raw'
window.trial = async () => {
  const inputs = []
  const start = performance.now()
  const log = (v) => console.log(Math.round((performance.now() - start) / 1000), v)
  for (const file of document.querySelector('input').files) {
    const id = crypto.randomUUID()
    inputs.push({ id, source: true, ...(await job({ action: 'import', target: id, file })) })
    log('import ' + file.size)
  }
  const fields = inputs[0].columns.map((left, i) => ({
    left,
    right: left,
    role: i === 0 ? 'Key' : i === 1 ? 'Compare' : 'Context',
  }))
  const result = await job(
    { action: 'workflow', inputs, file: 'test', modules: { test: code }, params: { fields } },
    log,
  )
  log('done')
  const sheet = result.outputs[0]
  const page = await job({ action: 'blocks', sheet })
  const root = await navigator.storage.getDirectory()
  const handle = await root.getFileHandle('result.csv', { create: true })
  await job({ action: 'export', sheet, handle, delimiter: ',' })
  log('export')
  let lines = 0
  for await (const chunk of (await handle.getFile()).stream()) for (const b of chunk) if (b === 10) lines++
  return {
    lines,
    count: page.total,
    metrics: result.metrics.map((m) => m.value),
    storage: await navigator.storage.estimate(),
  }
}
