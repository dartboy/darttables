import { describe } from './validate.js'
import { load, digest } from './loader.js'
import { field, identifier } from './data.js'
const norm = (...values) =>
  values
    .map((v) =>
      String(v ?? '')
        .trim()
        .replaceAll('-', '_'),
    )
    .join('|')
function register(db, name, fn) {
  db.createFunction(name, (_, ...args) => fn(...args), { arity: -1, deterministic: true })
}
async function source(def, role, s, index, open, version, indexColumns) {
  const spec = def.sources[role],
    keys = {}
  const column = (c) => {
    const i = s.columns.indexOf(c)
    if (i < 0) throw Error('WF-201 ' + role + ' requires column ' + c + '. Select a compatible source.')
    return field(i, s)
  }
  spec.columns.forEach(column)
  const adapt = (type, ...values) => {
    if (type === 'number')
      return norm(
        String(values[0] ?? '')
          .trim()
          .replace(/^(\d+)\.0+$/, '$1'),
      )
    if (!type) return norm(...values)
    return norm(def.transforms[type](...values))
  }
  const d = await open(s.id)
  try {
    if (indexColumns?.length) {
      const fields = indexColumns.map(column).join(',')
      d.exec(
        'CREATE INDEX IF NOT EXISTS exact_' +
          (await digest(fields)).slice(0, 24) +
          ' ON rows(' +
          fields +
          ')',
      )
    }
    const existing = new Set(
      d
        .exec({ sql: 'PRAGMA table_info(rows)', rowMode: 'array', returnValue: 'resultRows' })
        .map((r) => r[1]),
    )
    for (const [name, key] of Object.entries(spec.keys || {})) {
      const cols = Array.isArray(key) ? key : key.columns
      const id =
        'k' +
        (await digest(JSON.stringify([cols, key.as, key.as && key.as !== 'number' ? version : null]))).slice(
          0,
          24,
        )
      keys[name] = id
      if (existing.has(id)) continue
      const fn = 'compute' + id
      register(d, fn, (...v) => adapt(key.as, ...v))
      d.transaction(() => {
        d.exec('ALTER TABLE rows ADD COLUMN ' + id + ' TEXT')
        d.exec('UPDATE rows SET ' + id + '=' + fn + '(' + cols.map(column).join(',') + ')')
        d.exec('CREATE INDEX ix' + id + ' ON rows(' + id + ')')
      })
      existing.add(id)
    }
  } finally {
    d.close()
  }
  function qualify(c, a) {
    return (a ? identifier(a) + '.' : '') + identifier(c)
  }
  return {
    columns: s.columns,
    table: 's' + index + '.rows',
    rowCount: s.count,
    norm,
    normAs: adapt,
    field: (c, a) => qualify(column(c), a),
    key: (k, a) => {
      if (!keys[k]) throw Error('WF-202 Declare key ' + k)
      return qualify(keys[k], a)
    },
  }
}
function sqlApi(db) {
  const statements = new Map()
  const prep = (sql) => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql))
    return {
      run(...args) {
        statements.get(sql).bind(args).stepReset()
        return { changes: db.changes() }
      },
    }
  }
  return {
    prep,
    run: (sql, ...args) => prep(sql).run(...args),
    tx: (fn) => db.transaction(fn),
    exec: (sql) => {
      db.exec(sql)
    },
    get: (sql, ...bind) => db.selectObject(sql, bind.length ? bind : undefined),
    function: (name, fn) => register(db, name, fn),
    close: () => {
      for (const s of statements.values()) s.finalize()
    },
  }
}
export async function executeWorkflow(m, { db, open, schema, attach }) {
  const { def, versions } = await load(m.modules, m.file)
  const config = m.config ?? def.config?.defaults ?? {}
  def.config?.validate?.(config)
  if (m.action === 'validate') {
    const fields = describe(def, config)
    const count = def.api === 2 ? def.setup?.length || 0 : 0
    return {
      versions,
      name: def.name,
      description: def.description,
      id: def.id,
      api: def.api,
      inputs: fields.slice(count),
      settings: fields.slice(0, count),
      setup: def.api === 2 ? def.paired : def.setup,
      config,
      sources: def.sources,
    }
  }
  const src = {},
    params = def.validate?.(m.params, config) ?? m.params
  const inputs = m.inputs,
    seen = new Map()
  for (const [i, role] of Object.keys(def.sources).entries()) {
    const s = inputs[i]
    if (!s?.source) throw Error('WF-200 Select a source for ' + role)
    if (!seen.has(s.id)) seen.set(s.id, i)
    const fieldName = def.indexes?.[role]
    const side = (def.api === 2 ? def.paired : def.setup)?.roles.indexOf(role)
    const indexColumns =
      fieldName &&
      params[fieldName].filter((f) => f.role === 'Key').map((f) => (side === 0 ? f.left : f.right))
    if (indexColumns) postMessage({ progress: 'Preparing index · ' + def.sources[role].label })
    src[role] = await source(def, role, s, seen.get(s.id), open, versions, indexColumns)
  }
  for (const i of seen.values()) await attach(inputs[i], i)
  const tables = {}
  for (const [name, s] of Object.entries(m.tables || {})) {
    const i = inputs.length + Object.keys(tables).length
    await attach(s, i)
    const table = s.columnOrder
      ? '(SELECT rid,' +
        s.columns.map((_, j) => field(j, s) + ' AS ' + field(j)).join(',') +
        ' FROM s' +
        i +
        '.rows)'
      : 's' + i + '.rows'
    tables[name] = {
      table,
      columns: s.columns,
      rowCount: s.count,
      field(column, alias) {
        const index = s.columns.indexOf(column)
        if (index < 0) throw Error(name + ' requires column ' + column)
        return (alias ? identifier(alias) + '.' : '') + identifier(field(index))
      },
      async *rows() {
        const stmt = db.prepare('SELECT * FROM ' + table + ' ORDER BY rid')
        try {
          while (stmt.step()) yield stmt.get([]).slice(1)
        } finally {
          stmt.finalize()
        }
      },
    }
  }
  const outputs = [],
    issueMap = new Map(),
    metrics = new Map(),
    logs = [],
    reconciliation = [],
    handles = new Map(),
    api = sqlApi(db)
  const progress = (progress) => postMessage({ progress })
  function output(name, { columns = def.outputs.tables[name]?.columns, group, groups } = {}) {
    if (!columns?.length) throw Error('WF-203 Declare output columns for ' + name)
    const key = JSON.stringify([name, group])
    if (handles.has(key)) return handles.get(key).api
    const meta = {
      name,
      groups: groups && { ...groups, count: 0, counts: columns.map(() => 0) },
      columns,
      group,
      flags: def.outputs.tables[name]?.flags,
      id: crypto.randomUUID(),
      count: 0,
      source: true,
      output: true,
    }
    const spec = def.outputs.tables[name],
      flag = columns.indexOf(spec?.flags?.column)
    const h = {
      meta,
      api: {
        get rows() {
          return meta.count
        },
        async group(category, indices, records) {
          await h.ready
          if (
            !groups ||
            !records.length ||
            records.length > 2 ||
            !groups.categories.includes(category) ||
            new Set(indices).size !== indices.length ||
            indices.some((i) => !Number.isInteger(i) || i < 0 || i >= columns.length)
          )
            throw Error('Invalid output group')
          const first = meta.count + 1
          for (const cells of records) await h.api.row(cells)
          const gid = ++meta.groups.count
          h.group.bind([gid, first, meta.count, category, JSON.stringify(indices)]).stepReset()
          for (const i of indices) meta.groups.counts[i]++
        },
        async row(values, options = {}) {
          await h.ready
          const cells = columns.map((_, i) => String(values[i] ?? ''))
          if (flag >= 0)
            cells[flag] = [
              ...new Set((options.flags || []).map((x) => String(x).trim()).filter(Boolean)),
            ].join(' · ')
          h.insert.bind(cells).stepReset()
          meta.count++
          if (options.notes || options.style || options.cells)
            h.note.bind([meta.count, JSON.stringify(options)]).stepReset()
          if (meta.count % 5000 === 0) h.d.exec('COMMIT;BEGIN')
        },
      },
    }
    postMessage({ staging: meta.id })
    h.ready = open(meta.id, true).then((d) => {
      h.d = d
      schema(d, columns)
      d.exec('CREATE TABLE details(rid INTEGER PRIMARY KEY,info TEXT);BEGIN')
      if (groups) {
        d.exec(
          'CREATE TABLE blocks(gid INTEGER PRIMARY KEY,lo INTEGER,hi INTEGER,category TEXT,indices TEXT)',
        )
        h.group = d.prepare('INSERT INTO blocks VALUES(?,?,?,?,?)')
      }
      h.insert = d.prepare('INSERT INTO rows VALUES(NULL,' + columns.map(() => '?').join(',') + ')')
      h.note = d.prepare('INSERT INTO details VALUES(?,?)')
    })
    handles.set(key, h)
    outputs.push(meta)
    return h.api
  }
  try {
    await def.run({
      src,
      tables,
      params,
      setup: m.setup || {},
      config,
      db: api,
      output,
      async *rows(sql, ...args) {
        const stmt = db.prepare(sql)
        if (args.length) stmt.bind(args)
        try {
          while (stmt.step()) yield stmt.get({})
        } finally {
          stmt.finalize()
        }
      },
      issue(category, item, details = '', level = 'warning') {
        const key = JSON.stringify([category, item])
        if (!issueMap.has(key)) issueMap.set(key, { category, item, details, level })
      },
      reconcile(label, total, parts) {
        if (Object.values(parts).reduce((a, b) => a + b, 0) !== total)
          throw Error(label + ' totals do not balance')
        reconciliation.push({ label, total, parts })
      },
      kpi: (name, value, tone) => metrics.set(name, { name, value, tone }),
      step: (i) => progress(def.steps?.[i] || 'Running'),
      progress: (f) => {
        const n = Math.floor(f * 100)
        if (n !== m.last) {
          m.last = n
          progress(n + '%')
        }
      },
      log: (text) => logs.push(text),
    })
    for (const h of handles.values()) {
      await h.ready
      h.d.exec('COMMIT')
    }
    let summary
    try {
      if (typeof def.summary === 'function') summary = String(def.summary(params, config) ?? '')
    } catch (e) {
      logs.push('Summary unavailable: ' + e.message)
    }
    return {
      file: m.file,
      summary,
      switcherLabel: def.outputs.switcher?.label,
      name: def.name,
      api: def.api ?? 0,
      layout: def.outputs.layout,
      versions,
      params,
      setup: m.setup || {},
      config,
      outputs,
      issues: [...issueMap.values()],
      metrics: [...metrics.values()],
      reconciliation,
      logs,
      id: crypto.randomUUID(),
      created: Date.now(),
      sources: inputs.map((s) => ({ id: s.id, name: s.name })),
    }
  } finally {
    api.close()
    for (const h of handles.values()) {
      await h.ready.catch(() => {})
      h.group?.finalize()
      h.insert?.finalize()
      h.note?.finalize()
      h.d?.close()
    }
  }
}
