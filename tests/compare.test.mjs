import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { transform } from 'sucrase'
import { sharedColumns, restoreRoles, remapScope, suggest } from '../src/columnRoles.js'
import { pinState } from '../src/workflowState.js'
import { blockQuery } from '../src/blocks.js'
const code = transform(await readFile('src/compare.ts', 'utf8'), { transforms: ['typescript'] }).code.replace(
  "'darttables'",
  JSON.stringify(new URL('../src/workflowApi.js', import.meta.url).href),
)
const { default: workflow } = await import(
  'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
)

test('builtin pin is independent from installation order and respects unpin', () => {
  const catalog = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((k) => [k + '.ts', {}]))
  const old = pinState({ catalog })
  const next = pinState(old, { ...catalog, '@compare': {} })
  assert.deepEqual(next.pins, [...old.pins, '@compare'])
  assert.deepEqual(pinState({ ...next, pins: old.pins }, { ...catalog, '@compare': {} }).pins, old.pins)
  assert.equal(pinState({ catalog: { '@compare': {}, ...catalog } }).pins.length, 6)
})
test('shared headers exclude ambiguous originals and remap remembered choices and filters', () => {
  const before = {
    columns: ['Name', 'ID', 'Price', 'Price (2)', 'Foo'],
    headers: [' Name', 'ID', 'Price', 'price ', 'Foo'],
    scope: { columnFilters: { 1: {} }, tableFilter: [{ rules: [{ column: 0 }] }] },
  }
  const after = { columns: ['id', 'Price', 'NAME', 'Bar'] }
  const { shared, excluded } = sharedColumns(before, after)
  assert.deepEqual(shared, [
    { left: 'Name', right: 'NAME' },
    { left: 'ID', right: 'id' },
  ])
  assert.deepEqual(
    excluded.map((f) => f.reason),
    ['Ambiguous', 'Before only', 'After only'],
  )
  assert.equal(suggest(shared, [before.columns, after.columns]), 'ID')
  assert.deepEqual(
    restoreRoles(shared, [{ left: 'id', role: 'Key' }]).map((f) => f.role),
    ['Compare', 'Key'],
  )
  const scope = remapScope(before, after)
  assert.deepEqual(scope.columnFilters, { 0: {} })
  assert.equal(scope.tableFilter[0].rules[0].column, 2)
  assert.equal(remapScope(before, { columns: ['ID'] }), null)
})
async function run(before, after, options = {}) {
  const db = new DatabaseSync(':memory:')
  const names = ['ID', 'Location', 'Price', 'Name', 'Memo', 'Time']
  const fields = names.map((left, i) => ({
    left,
    right: left,
    role: ['Key', 'Key', 'Compare', 'Compare', 'Context', 'Hide'][i],
  }))
  const src = {},
    out = {},
    metrics = {},
    totals = []
  for (const [table, rows] of Object.entries({ before, after })) {
    db.exec(
      'CREATE TABLE ' +
        table +
        '(rid INTEGER PRIMARY KEY,ID TEXT,Location TEXT,Price TEXT,Name TEXT,Memo TEXT,Time TEXT)',
    )
    for (const r of rows)
      db.prepare('INSERT INTO ' + table + ' VALUES(NULL,?,?,?,?,?,?)').run(...names.map((_, i) => r[i] ?? ''))
    src[table] = { table, field: (x) => x, rowCount: rows.length }
  }
  try {
    await workflow.run({
      params: { fields, ...options },
      src,
      async *rows(sql) {
        yield* db.prepare(sql).iterate()
      },
      output(name) {
        const records = (out[name] = [])
        return {
          get rows() {
            return records.length
          },
          row: (r) => records.push(r),
          group: (category, indices, rows) => records.push({ category, indices, rows }),
        }
      },
      kpi: (k, n) => (metrics[k] = n),
      step() {},
      progress() {},
      reconcile(label, n, parts) {
        assert.equal(
          Object.values(parts).reduce((a, b) => a + b),
          n,
        )
        totals.push(parts)
      },
    })
    return { ...out, metrics, totals }
  } finally {
    db.close()
  }
}
test('composite exact keys, sparse changes, text options and source order', async () => {
  const before = [
    ['A|B', 'C', '10', 'Hat', 'old', '1'],
    ['A', 'B|C', '2', 'Y'],
    ['001', 'NY', '3'],
    ['😀', 'NY', '7'],
    ['\ue000', 'NY', '2'],
  ]
  const after = [
    ['1', 'NY', '3'],
    ['A', 'B|C', '2', 'Y', 'new'],
    ['A|B', 'C', '10.00', ' HAT ', 'new', '2'],
    ['\ue000', 'NY', '2'],
    ['😀', 'NY', '7'],
  ]
  const report = await run(before, after)
  assert.deepEqual(report.metrics, { Changed: 1, Added: 1, Removed: 1, Unchanged: 3, 'Rows in review': 0 })
  const pair = report.Changes.find((r) => r.category === 'Changed')
  assert.deepEqual(pair.indices, [3, 4])
  assert.deepEqual(pair.rows[0], ['Before', 'A|B', 'C', '10', 'Hat', 'old', 'Price, Name'])
  assert.deepEqual(
    (await run(before, after, { fold: true, trim: true })).Changes.find((r) => r.category === 'Changed')
      .indices,
    [3],
  )
  assert.equal((await run(before, before.slice().reverse())).Changes.length, 0)
})
test('asymmetric duplicates and blank key components reconcile independently', async () => {
  const result = await run(
    [
      ['a', 'X'],
      ['a', 'X'],
      ['a', 'X'],
      ['b', ' '],
      ['c', 'X'],
    ],
    [
      ['a', 'X'],
      ['c', 'X', '1'],
    ],
  )
  assert.equal(result['Needs Review'].length, 5)
  assert.deepEqual(
    result.totals.map((t) => t['In review']),
    [4, 1],
  )
  assert.deepEqual(
    result.Changes.map((r) => r.category),
    ['Changed'],
  )
})
test('pagination, multi-chip union, search, sorting and filtered CSV preserve complete pairs', () => {
  const db = new DatabaseSync(':memory:')
  db.exec(
    'CREATE TABLE blocks(gid INTEGER PRIMARY KEY,lo,hi,category,indices);CREATE TABLE rows(rid INTEGER PRIMARY KEY,c0,c1,c2)',
  )
  for (let i = 1; i <= 54; i++) {
    db.prepare('INSERT INTO blocks VALUES(?,?,?,?,?)').run(
      i,
      i * 2 - 1,
      i * 2,
      'Changed',
      i % 2 ? '[1,2]' : '[2]',
    )
    for (const j of [0, 1])
      db.prepare('INSERT INTO rows VALUES(?,?,?,?)').run(
        i * 2 - 1 + j,
        j ? 'After' : 'Before',
        String(i),
        j ? 'new' : 'old',
      )
  }
  const query = (sql, args) => {
    const st = db.prepare(sql)
    st.setReturnArrays(true)
    return st.all(...args)
  }
  for (const sort of [undefined, 1]) {
    const q = blockQuery({
      columns: ['Change', 'ID', 'Name'],
      indices: [1, 2],
      filter: 'new',
      offset: 50,
      sort,
    })
    const page = q.page(query)
    assert.equal(page.total, 54)
    assert.deepEqual(page.counts, [0, 27, 54])
    assert.equal(page.data.length, 8)
    assert.deepEqual(
      query(q.sql, q.args).map((r) => r[1]),
      Array(54).fill(['Before', 'After']).flat(),
    )
  }
  db.close()
})
