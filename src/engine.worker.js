import { transformNumber } from './numbers.js'
import { physical, arrange } from './columns.js'
import { sortKey } from './filters.js'
import { records } from './import.js'
import init from '@sqlite.org/sqlite-wasm'
import Papa from 'papaparse'
import { field, labels, view, joinSQL, valueSource } from './data.js'
import { facetValues, importCounts, invalidateFacets } from './facets.js'
// Only the synchronous access handle pool is used. Isolated origins also
// enable SQLite's proxy-based VFSes, which would spawn unused workers.
globalThis.sqlite3ApiConfig = { disable: { vfs: { opfs: true, 'opfs-wl': true } } }
let sqlite, db
const pools = new Map()
async function pool(id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid dataset')
  if (pools.has(id)) await pools.get(id).unpauseVfs()
  else
    pools.set(
      id,
      await sqlite.installOpfsSAHPoolVfs({ name: 'p' + id, directory: '/tables/' + id, initialCapacity: 5 }),
    )
  return pools.get(id)
}
async function open(id, create = false) {
  const p = await pool(id)
  if (!create && !p.getFileNames().includes('/data')) throw Error('Dataset missing. Restore a backup.')
  const d = new p.OpfsSAHPoolDb('/data')
  d.exec('pragma cache_size=-16384;pragma temp_store=file')
  return d
}
async function attach(s, i) {
  await pool(s.id)
  db.exec({ sql: 'ATTACH ? AS s' + i, bind: ['file:/data?vfs=p' + s.id + '&mode=ro'] })
}
const query = (sql, bind = []) => db.exec({ sql, bind, rowMode: 'array', returnValue: 'resultRows' })
const run = (sql, bind = []) => db.exec({ sql, bind })
function registerFilters(checks) {
  if (checks.length)
    db.createFunction('filter_match', (_, index, value) => Number(checks[index](value ?? '')), {
      arity: 2,
      deterministic: true,
    })
}
function schema(d, columns) {
  if (!columns.length || columns.length > 1900) throw Error('Expected 1–1900 columns')
  d.exec(
    'CREATE TABLE rows(rid INTEGER PRIMARY KEY,' + columns.map((_, i) => field(i) + ' TEXT').join(',') + ')',
  )
  d.exec(
    'CREATE TABLE history(seq INTEGER PRIMARY KEY,rid INTEGER,col INTEGER,old TEXT,val TEXT,applied INTEGER)',
  )
}
function* batches(rows) {
  for (let n = 0; n < rows.length; n += 2000) yield rows.slice(n, n + 2000)
}
async function ingest(file, rows, preview = false) {
  let sample = preview ? [] : null
  let columns,
    headers,
    counts,
    stmt,
    count = 0
  run('pragma journal_mode=off;pragma synchronous=off')
  try {
    for await (const data of rows
      ? batches(rows)
      : records(file, /\.tsv$/i.test(file.name) ? '\t' : ',', preview)) {
      if (!columns && data.length) {
        headers = data.shift()
        columns = labels(headers)

        schema(db, columns)
        if (file?.size >= 1000000) counts = importCounts(columns.length)
        stmt = db.prepare('INSERT INTO rows VALUES (NULL,' + columns.map(() => '?').join(',') + ')')
      }
      db.transaction(() => {
        for (const row of data) {
          if (row.length !== columns.length) throw Error('Unexpected column count at record ' + (count + 2))
          if (sample) {
            sample.push(row)
            if (sample.length === 100) {
              postMessage({ progress: 'Opening table', preview: { columns, rows: sample } })
              sample = null
            }
          }
          counts?.add(row)
          stmt.bind(row).stepReset()
          count++
        }
      })
      postMessage({ progress: count.toLocaleString() + ' rows', count })
    }
    if (!columns) throw Error('Empty file')
    if (count >= 50000) counts?.save(query, run)
    if (sample) postMessage({ progress: 'Opening table', preview: { columns, rows: sample } })
    return { columns, headers, count }
  } finally {
    stmt?.finalize()
  }
}
// Keep changed rows in SQLite. Capture every column before updating any filter inputs.
function applyColumnEdits(seq, cols, undo) {
  for (const col of cols)
    run(
      'UPDATE rows SET ' +
        field(col) +
        '=' +
        (undo ? 'old' : 'val') +
        ' FROM number_edits AS e WHERE e.seq=? AND e.col=? AND rows.rid=e.rid',
      [seq, col],
    )
}
function transformColumns({ sheet, operation, cols }, where, args) {
  if (sheet.source) throw Error('This source is read only')
  const positions = cols.map((col) => {
    if (!sheet.columns[col]) throw Error('Unknown column')
    return physical(sheet, col)
  })
  if (operation !== 'underscores')
    db.createFunction('transform_number', (_, v) => transformNumber(v, operation), {
      arity: 1,
      deterministic: true,
    })
  db.transaction(() => {
    run(
      'CREATE TABLE IF NOT EXISTS number_edits(seq INTEGER,col INTEGER,rid INTEGER,old TEXT,val TEXT,PRIMARY KEY(seq,col,rid)) WITHOUT ROWID',
    )
    run(
      'CREATE TRIGGER IF NOT EXISTS forget_numbers AFTER DELETE ON history BEGIN DELETE FROM number_edits WHERE seq=OLD.seq; END',
    )
    const [[seq]] = query('SELECT coalesce(max(seq),0)+1 FROM history')
    let count = 0
    for (const col of positions) {
      const name = field(col)
      const next = operation === 'underscores' ? `replace(${name},'-','_')` : `transform_number(${name})`
      run(
        `INSERT INTO number_edits SELECT ?,?,rid,${name},${next} FROM rows${where}` +
          (where ? ' AND ' : ' WHERE ') +
          `${next} IS NOT ${name}`,
        [seq, col, ...args],
      )
      count += db.changes()
    }
    if (!count) return
    run('DELETE FROM history WHERE applied=0')
    const step = JSON.stringify({ numbers: positions })
    run('INSERT INTO history VALUES(?,NULL,NULL,?,?,1)', [seq, step, step])
    invalidateFacets(query, run)
    applyColumnEdits(seq, positions, false)
  })
}
function edit({ sheet, action, rid, col, value, from, to }) {
  if (sheet.source) throw Error('This source is read only')
  let patch
  db.transaction(() => {
    invalidateFacets(query, run)
    if (action === 'columns') {
      patch = arrange(sheet, from, to)
      const restore =
        to === null ? Object.fromEntries(Object.keys(patch).map((k) => [k, sheet[k]])) : undefined
      if (restore) restore.remainingRules = patch.tableFilter
      run('DELETE FROM history WHERE applied=0')
      // A null row ID distinguishes structural changes from cell edits.
      run('INSERT INTO history VALUES(NULL,NULL,NULL,?,?,1)', [
        JSON.stringify({ from: to, to: from, restore }),
        JSON.stringify({ from, to }),
      ])
      return
    }
    if (action === 'edit') {
      if (!sheet.columns[col]) throw Error('Unknown column')
      const [[old]] = query('SELECT ' + field(col, sheet) + ' FROM rows WHERE rid=?', [rid])
      if (old === value) return
      run('DELETE FROM history WHERE applied=0')
      run('INSERT INTO history VALUES(NULL,?,?,?,?,1)', [rid, col, old, value])
    } else {
      const undo = action === 'undo'
      const op = query(
        'SELECT * FROM history WHERE applied=' +
          (undo ? '1 ORDER BY seq DESC' : '0 ORDER BY seq') +
          ' LIMIT 1',
      )[0]
      if (!op) return
      rid = op[1]
      col = op[2]
      value = op[undo ? 3 : 4]
      run('UPDATE history SET applied=? WHERE seq=?', [undo ? 0 : 1, op[0]])
      if (rid === null) {
        const step = JSON.parse(value)
        if (step.numbers) return applyColumnEdits(op[0], step.numbers, undo)
        patch = arrange(sheet, step.from, step.to, step.restore)
        return
      }
    }
    run('UPDATE rows SET ' + field(col, sheet) + '=? WHERE rid=?', [value, rid])
  })
  return patch
}
async function execute(m) {
  const { action, sheet, inputs = [], target } = m
  sqlite ??= await init()
  if (action === 'remove') return void (await (await pool(sheet.id)).removeVfs())
  if (action === 'workflow' || action === 'validate') {
    db = new sqlite.oo1.DB(':memory:')
    return (await import('./workflow.js')).executeWorkflow(m, { db, query, open, schema, attach })
  }
  db = target ? await open(target, true) : sheet ? await open(sheet.id) : new sqlite.oo1.DB(':memory:')
  if (action === 'import') return ingest(m.file, m.rows, m.preview)
  for (const [i, s] of inputs.entries()) await attach(s, i)
  if (action === 'profile') {
    const sample = query(
      'SELECT ' + sheet.columns.map((_, i) => field(i, sheet)).join(',') + ' FROM rows LIMIT 250',
    )
    return sheet.columns.filter(
      (_, i) =>
        sample.length &&
        sample.every((r) => r[i].trim()) &&
        new Set(sample.map((r) => r[i])).size === sample.length,
    )
  }
  const inputRows = (i) =>
    'SELECT ' +
    inputs[i].columns.map((_, j) => field(j, inputs[i])).join(',') +
    ' FROM s' +
    i +
    '.rows ORDER BY rid'
  if (action === 'scratch' && m.op === 'compareTables') {
    const { tableComparison } = await import('./scratch.js')
    function* rows(i) {
      const stmt = db.prepare(inputRows(i))
      try {
        while (stmt.step()) yield stmt.get([])
      } finally {
        stmt.finalize()
      }
    }
    return tableComparison(inputs, Array.from(rows(0)), rows(1))
  }
  if (action === 'scratch') {
    const { scratchData, describe, normalize, letters } = await import('./scratch.js')
    let meta, stats
    if (m.op === 'file') {
      const { columns, headers, count } = await ingest(m.file, null, true)
      return {
        id: target,
        name: m.file.name,
        custom: true,
        columns,
        first: headers,
        previous: letters(columns.length),
        count,
      }
    }
    if (m.op === 'transform' && m.operation === 'underscores') {
      const input = inputs[0]
      const { where, args, checks } = view(input)
      registerFilters(checks)
      meta = { ...input }
      delete meta.columnOrder
      const fields = input.columns.map((_, j) => {
        const name = field(j, input)
        if (j !== m.cols[0]) return name
        const replaced = `replace(${name},'-','_')`
        return where
          ? `CASE WHEN rid IN (SELECT rid FROM s0.rows${where}) THEN ${replaced} ELSE ${name} END`
          : replaced
      })
      schema(db, meta.columns)
      run('INSERT INTO rows SELECT rid,' + fields.join(',') + ' FROM s0.rows ORDER BY rid', args)
      stats = meta.columns.length === 1 ? describe(query('SELECT c0 FROM rows'), 1) : { count: db.changes() }
    } else if (m.op === 'saved') {
      const { name, columns } = inputs[0]
      meta = { name, columns, custom: true, manual: true, saved: true }
      // Rebuild contiguous row IDs and turn empty join cells into clipboard-style blanks.
      schema(db, columns)
      const fields = columns.map((_, i) => `coalesce(${field(i, inputs[0])},'')`)
      run('INSERT INTO rows SELECT NULL,' + fields.join(',') + ' FROM s0.rows ORDER BY rid')
      stats = columns.length === 1 ? describe(query('SELECT c0 FROM rows'), 1) : { count: db.changes() }
    } else {
      const result = scratchData(m, (i) => query(inputRows(i)))
      if (result.choices) return result
      meta = result.meta
      stats = describe(result.rows, meta.columns.length)
      await ingest(null, [meta.columns, ...result.rows])
    }
    if (stats.unique < stats.values) {
      run('CREATE TABLE repeated(rid INTEGER PRIMARY KEY)')
      db.createFunction('normalized', (_, v) => normalize(v), { arity: 1, deterministic: true })
      run(
        "INSERT INTO repeated SELECT rid FROM (SELECT rid, normalized(c0) AS k, count(*) OVER (PARTITION BY normalized(c0)) AS n FROM rows) WHERE k<>'' AND n>1",
      )
    } else meta.repeated = false
    return { ...meta, ...stats, id: target }
  }
  if (action === 'copy') {
    const { columns, count } = inputs[0]
    schema(db, columns)
    run(
      'INSERT INTO rows SELECT rid,' + columns.map((_, i) => field(i, inputs[0])).join(',') + ' FROM s0.rows',
    )
    if (inputs[0].repeated) run('CREATE TABLE repeated AS SELECT * FROM s0.repeated')
    return { columns, headers: inputs[0].headers, count }
  }
  if (action === 'join' || action === 'preview') {
    const { columns, select, from } = joinSQL(...inputs, m.a, m.b, m.kind)
    if (action === 'preview') return query('SELECT count(*)' + from)[0][0]
    schema(db, columns)
    run('INSERT INTO rows SELECT NULL,' + select + from)
    return { columns, count: db.changes() }
  }
  if (['columns', 'edit', 'undo', 'redo'].includes(action)) return edit(m)
  if (action === 'hasChoice')
    return !!query(
      'SELECT 1 FROM (' +
        valueSource(sheet, m.column) +
        ') WHERE v NOT IN (SELECT value FROM json_each(?)) LIMIT 1',
      [JSON.stringify(m.values)],
    ).length
  if (action === 'values') {
    if (m.interrupt)
      sqlite.capi.sqlite3_progress_handler(db.pointer, 10000, () => Atomics.load(m.interrupt, 0), 0)
    return facetValues(m, query, run, registerFilters)
  }
  const { where, order, args, checks } = view(sheet)
  registerFilters(checks)
  if (action === 'separator') {
    const name = field(m.column, sheet)
    const [[last]] = query('SELECT max(rid) FROM rows')
    const end = m.start + 250000
    const from = ' FROM rows' + where + (where ? ' AND ' : ' WHERE ') + 'rid>? AND rid<=? AND '
    const hit = (char) =>
      query('SELECT 1' + from + 'instr(' + name + ',?) LIMIT 1', [...args, m.start, end, char]).length
    return { last, end, value: hit('-') ? '-' : hit('_') ? '_' : null }
  }
  if (action === 'transform') return transformColumns(m, where, args)
  if (action === 'snapshot') {
    schema(db, sheet.columns)
    run(
      'INSERT INTO rows SELECT rid,' +
        sheet.columns.map((_, i) => field(i, sheet)).join(',') +
        ' FROM s0.rows' +
        where +
        ' ORDER BY rid',
      args,
    )
    return { columns: sheet.columns, headers: sheet.headers, count: db.changes() }
  }
  if (sheet.sort != null)
    db.createFunction('sort_key', (_, value) => sortKey(value, sheet.numericSort), {
      arity: 1,
      deterministic: true,
    })
  if (action === 'selection') {
    // Read only the selected columns. Stream past unselected rows in display order.
    const { parts, cols, solo } = m
    const { summary } = await import('./selection.js')
    const stmt = db.prepare(
      'SELECT ' + cols.map((i) => field(i, sheet)).join(',') + ' FROM rows' + where + order,
    )
    const data = solo ? [] : new Map()
    let index = 0
    try {
      if (args.length) stmt.bind(args)
      while (stmt.step()) {
        const r = index++
        const selected = parts.filter(({ box: [a, , d] }) => a <= r && r <= d)
        if (!selected.length) continue
        const row = stmt.get([])
        if (!solo) data.set(r, row)
        else {
          for (let j = 0; j < cols.length; j++)
            if (!selected.some(({ box: [, b, , e] }) => b <= cols[j] && cols[j] <= e)) row[j] = ''
          data.push(row)
        }
      }
    } finally {
      stmt.finalize()
    }
    return solo ? { text: Papa.unparse(data, { delimiter: '\t' }), ...summary(parts, data.length) } : data
  }
  if (action === 'column') {
    const rows = query('SELECT ' + field(m.column, sheet) + ' FROM rows' + where + order, args)
    return Papa.unparse(rows, { delimiter: '\t' })
  }
  if (
    action === 'blocks' ||
    (action === 'export' &&
      sheet.groups &&
      (sheet.category || sheet.indices?.length || sheet.filter || sheet.sort != null))
  ) {
    const { blockQuery } = await import('./blocks.js')
    const q = blockQuery(sheet)
    if (action === 'blocks') return q.page(query)
    return exportRows(m, q.sql, q.args)
  }
  if (action === 'export') {
    return exportRows(
      m,
      'SELECT rid,' + sheet.columns.map((_, i) => field(i, sheet)).join(',') + ' FROM rows' + where + order,
      args,
    )
  }
  async function exportRows(m, sql, args) {
    const dest = await m.handle.createWritable()
    try {
      const writer = ['xlsx', 'ods'].includes(m.format)
        ? (await import('./book/export.js')).tableWriter(m.format)
        : null
      const write = async (rows) =>
        writer ? writer.append(rows) : dest.write(Papa.unparse(rows, { delimiter: m.delimiter }) + '\r\n')
      if (m.headers !== false) await write([sheet.columns])
      const stmt = db.prepare(sql)
      if (args.length) stmt.bind(args)
      try {
        let batch = []
        while (stmt.step()) {
          batch.push(stmt.get([]).slice(1))
          if (batch.length === 2000) {
            await write(batch)
            batch = []
          }
        }
        if (batch.length) await write(batch)
      } finally {
        stmt.finalize()
      }
      if (writer) await dest.write(writer.finish())
      await dest.close()
    } catch (e) {
      await dest.abort().catch(() => {})
      throw e
    }
    return
  }
  const total = where ? query('SELECT count(*) FROM rows' + where, args)[0][0] : sheet.count
  const columns = sheet.columns.map((_, i) => 'r.' + field(i, sheet)).join(',')
  const from = sheet.output ? ' FROM rows r LEFT JOIN details d ON d.rid=r.rid' : ' FROM rows r'
  const rows = query(
    'SELECT r.rid AS rid,' +
      columns +
      (sheet.output ? ',d.info' : '') +
      from +
      where +
      order +
      ' LIMIT 100 OFFSET ?',
    [...args, sheet.offset || 0],
  )
  const details = {}
  if (sheet.output)
    for (const row of rows) {
      const info = row.pop()
      if (info) details[row[0]] = JSON.parse(info)
    }
  const [undo, redo] =
    sheet.output || sheet.source
      ? []
      : query(
          'SELECT EXISTS(SELECT 1 FROM history WHERE applied=1), EXISTS(SELECT 1 FROM history WHERE applied=0)',
        )[0]
  return { total, details, rows, undo: !!undo, redo: !!redo }
}
onmessage = async ({ data }) => {
  let response
  try {
    response = { result: await execute(data) }
  } catch (e) {
    response = { error: e.message || String(e) }
  } finally {
    db?.close()
    db = null
    for (const p of pools.values()) if (data.action !== 'remove') p.pauseVfs()
    if (data.action === 'remove') pools.clear()
  }
  postMessage(response)
}
