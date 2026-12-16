import * as duck from '@duckdb/duckdb-wasm'
import wasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url'
import script from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url'
import { measure } from './measure.js'
async function trial(files, load) {
  const db = new duck.AsyncDuckDB(new duck.VoidLogger(), new Worker(script))
  try {
    await db.instantiate(wasm)
    await db.open({ accessMode: duck.DuckDBAccessMode.READ_WRITE, path: 'opfs://trial.db' })
    const c = await db.connect()
    const query = async (sql) => (await c.query(sql)).toArray().map((row) => row.toArray())
    if (load) {
      const imports = []
      for (const [i, f] of files.entries()) {
        const start = performance.now()
        await db.registerFileHandle(f.name, f, duck.DuckDBDataProtocol.BROWSER_FILEREADER, true)
        await query(
          'CREATE TABLE t' + i + " AS SELECT * FROM read_csv('" + f.name + "',header=true,all_varchar=true)",
        )
        imports.push(Math.round(performance.now() - start))
      }
      await query('checkpoint')
      await c.close()
      await db.flushFiles()
      return { imports }
    }
    return await measure(query)
  } finally {
    await db.terminate()
    await new Promise((r) => setTimeout(r, 150))
  }
}
window.run = async (engine) => {
  const files = Array.from(document.querySelector('input').files)
  const start = performance.now()
  await files[0].slice(0, 65536).text()
  const result = { previewRead: performance.now() - start }
  try {
    for (const load of [true, false]) {
      if (engine === 'duck') Object.assign(result, await trial(files, load))
      else {
        const w = new Worker(new URL('./trial.worker.js', import.meta.url), { type: 'module' })
        try {
          Object.assign(
            result,
            await new Promise((resolve, reject) => {
              w.onmessage = (e) => (e.data.error ? reject(Error(e.data.error)) : resolve(e.data))
              w.onerror = (e) => reject(Error(e.message))
              w.postMessage({ files, load })
            }),
          )
        } finally {
          w.terminate()
        }
      }
    }
    result.bytes = (await navigator.storage.estimate()).usage
  } catch (e) {
    result.error = e.message
  }
  return result
}
