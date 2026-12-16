import init from '@sqlite.org/sqlite-wasm'
import Papa from 'papaparse'
import { measure } from './measure.js'
onmessage = async ({ data: { files, load } }) => {
  try {
    const sqlite = await init()
    const pool = await sqlite.installOpfsSAHPoolVfs({ initialCapacity: 8 })
    const db = new pool.OpfsSAHPoolDb('/trial')
    const query = (sql) => db.exec({ sql, rowMode: 'array', returnValue: 'resultRows' })
    const result = {
      options: query('pragma compile_options')
        .flat()
        .filter((x) => /TEMP_STORE|WAL/.test(x)),
    }
    db.exec('pragma temp_store=file;pragma cache_size=-65536')
    if (load) {
      db.exec('pragma journal_mode=off;pragma synchronous=off')
      result.imports = []
      for (const [i, file] of files.entries()) {
        const start = performance.now()
        db.exec('create table t' + i + '(ref text,zone text,memo text)')
        const stmt = db.prepare('insert into t' + i + ' values (?,?,?)')
        let first = true
        await new Promise((resolve, reject) =>
          Papa.parse(file, {
            skipEmptyLines: true,
            chunkSize: 1048576,
            delimiter: ',',
            chunk({ data }, parser) {
              try {
                db.transaction(() => {
                  for (const row of data) {
                    if (first) {
                      first = false
                      continue
                    }
                    stmt.bind(row).stepReset()
                  }
                })
              } catch (e) {
                reject(e)
                parser.abort()
              }
            },
            complete: resolve,
            error: reject,
          }),
        )
        stmt.finalize()
        result.imports.push(Math.round(performance.now() - start))
      }
    } else Object.assign(result, await measure(query))
    db.close()
    pool.pauseVfs()
    postMessage(result)
  } catch (e) {
    postMessage({ error: e.message })
  }
}
