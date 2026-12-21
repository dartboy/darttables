import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { view, joinSQL, labels } from '../src/data.js'
import { records } from '../src/import.js'

test('UTF-8, quoted newlines, delimiters and trailing empty fields survive byte boundaries', async () => {
  const value = 'a'.repeat(1048575) + '🌊'
  const rows = []
  for await (const batch of records(new Blob([value + ',b\r\n"c\nd","e,f"\r\ng,\r\n']), ','))
    rows.push(...batch)
  assert.deepEqual(rows, [
    [value, 'b'],
    ['c\nd', 'e,f'],
    ['g', ''],
  ])
})
test('Malformed quoted data fails', async () => {
  await assert.rejects(async () => {
    for await (const _ of records(new Blob(['a,b\n"oops,1']), ',')) {
    }
  })
})
test('Column names are distinct, filter arguments are bound', () => {
  assert.deepEqual(labels(['', 'Name', 'name']), ['Column 1', 'Name', 'name (2)'])
  const sql = view({ filter: "' OR 1=1", columns: ['a'] })
  assert(!sql.where.includes('OR 1=1'))
  assert.deepEqual(sql.args, ["' OR 1=1"])
})
test('Sheet joins preserve duplicate matches and compare changed and missing records', () => {
  const db = new DatabaseSync(':memory:')
  const sheet = { columns: ['id', 'value'] }
  for (const s of ['s0', 's1'])
    db.exec(
      "ATTACH ':memory:' AS " + s + '; CREATE TABLE ' + s + '.rows(rid INTEGER PRIMARY KEY,c0 TEXT,c1 TEXT)',
    )
  db.exec(
    "INSERT INTO s0.rows(c0,c1) VALUES ('1','a'),('2','c'),('1','b'); INSERT INTO s1.rows(c0,c1) VALUES ('1','a'),('3','z')",
  )
  for (const [kind, n] of Object.entries({ inner: 2, left: 3, full: 4, compare: 3 })) {
    const { select, from } = joinSQL(sheet, sheet, 0, 0, kind)
    assert.equal(db.prepare('SELECT ' + select + from).all().length, n)
  }
  db.close()
})
import { describe, parseInputs } from '../src/validate.js'
test('Conditional fields, numeric bounds and pasted values', () => {
  const inputs = [
    { name: 'count', kind: 'number', label: 'Count', min: 1, max: 5 },
    { name: 'items', kind: 'paste', label: 'Items', accept: /^\d+$/, when: { field: 'count', equals: 2 } },
  ]
  assert.deepEqual(parseInputs(inputs, { count: 2, items: '03,4' }).items, ['03', '4'])
  assert.throws(() => parseInputs(inputs, { count: 2, items: 'a' }))
  assert.throws(() => parseInputs(inputs, { count: 0 }))
  assert.doesNotThrow(() => parseInputs(inputs, { count: 1 }))
  assert.throws(() => describe({ sources: {}, inputs: [...inputs, ...inputs] }, {}), /WF-104/)
  assert.throws(() => describe({ sources: { x: { columns: ['a'], keys: { bad: ['b'] } } } }, {}), /WF-202/)
})
test('Related table uses an exact, bound filter', () => {
  const row = view({ output: true, columns: ['x', 'y'], related: { column: 'y', value: "' OR true" } })
  assert.equal(row.where, ' WHERE c1=?')
  assert.deepEqual(row.args, ["' OR true"])
})
test('CSV reader keeps a quoted multiline value across multiple chunks', async () => {
  const long = 'row\n' + 'a'.repeat(2200000)
  const batches = await Array.fromAsync(records(new Blob(['name,description\n1,"' + long + '"\n']), ','))
  assert.deepEqual(batches.flat(), [
    ['name', 'description'],
    ['1', long],
  ])
})

test('Preview batches retain complete records across split UTF-8 and quoted newlines', async () => {
  const rows = Array.from({ length: 110 }, (_, i) => [String(i), '🌊\n' + 'x'.repeat(450)])
  const bytes = new TextEncoder().encode(
    'id,memo\r\n' + rows.map(([id, v]) => id + ',"' + v + '"\r\n').join(''),
  )
  const file = {
    stream: () =>
      new ReadableStream({
        start(controller) {
          for (let i = 0; i < bytes.length; i += 401) controller.enqueue(bytes.slice(i, i + 401))
          controller.close()
        },
      }),
  }
  const batches = await Array.fromAsync(records(file, ',', true))
  assert.ok(batches.length > 1)
  assert.deepEqual(batches.flat(), [['id', 'memo'], ...rows])
})
