import test from 'node:test'
import assert from 'node:assert/strict'
import { arrange } from '../src/columns.js'
import { view, joinSQL } from '../src/data.js'
import { openBook } from '../src/book/model.js'
import { query } from '../src/book/query.js'
import { fixture } from '../tools/fixtures.mjs'
import { scratchData } from '../src/scratch.js'

test('column moves and deletion keep storage, headings and filters aligned', () => {
  const sheet = {
    columns: ['A', 'B', 'C'],
    headers: ['a', 'b', 'c'],
    widths: { 1: 110 },
    sort: 1,
    columnFilters: { 1: { values: ['x'], groups: [], exclude: false } },
    tableFilter: [
      {
        rules: [
          { column: 1, value: '', op: 'is blank' },
          { column: 0, value: '', op: 'is not blank' },
        ],
      },
    ],
  }
  const moved = { ...sheet, ...arrange(sheet, 0, 2) }
  assert.deepEqual(moved.columnOrder, [1, 2, 0])
  assert.equal(moved.sort, 0)
  assert.deepEqual(moved.widths, { 0: 110 })
  const deleted = { ...moved, ...arrange(moved, 0, null) }
  assert.deepEqual(deleted.headers, ['c', 'a'])
  assert.equal(deleted.sort, null)
  assert.deepEqual(deleted.columnFilters, {})
  assert.deepEqual(deleted.tableFilter, [{ rules: [{ column: 1, value: '', op: 'is not blank' }] }])
  assert.match(view(deleted).where, /c0/)
  assert.match(joinSQL(deleted, moved, 0, 0, 'left').from, /l.c2=r.c1/)
  const restored = arrange(deleted, null, 0, { ...moved, remainingRules: deleted.tableFilter })
  assert.deepEqual(restored, moved)
  assert.throws(() => arrange({ columns: ['only'] }, 0, null))
})

test('scratch changes carry the original header row and matching key with the data', () => {
  const data = scratchData(
    {
      op: 'columns',
      inputs: [{ columns: ['A', 'B'], first: ['a', 'b'], previous: ['X', 'Y'] }],
      from: 0,
      to: 1,
    },
    () => [['1', '2']],
  )
  assert.deepEqual(data.rows, [['2', '1']])
  assert.equal(data.meta.matchColumn, 1)
  assert.deepEqual(data.meta.first, ['b', 'a'])
  assert.deepEqual(data.meta.previous, ['Y', 'X'])
})

test('worksheet copy, cut, filtering and results follow displayed order with original edit addresses', () => {
  const book = openBook(fixture('xlsx'), 'xlsx')
  const view = { columnOrder: [1, 0] }
  const run = (action, extra) => query(book, { i: 0, view, action, ...extra })
  assert.deepEqual(run('results').rows, [
    ['1', 'Name'],
    ['2', 'Nick'],
  ])
  const result = run('selection', { parts: [{ kind: 'cells', box: [2, 1, 2, 2] }], cut: true })
  assert.equal(result.text, '2\tNick')
  assert.deepEqual(
    result.batch.map((e) => e.c),
    [2, 1],
  )
  assert.deepEqual(
    run('query', {
      view: { ...view, columnFilters: { 1: { values: ['Nick'], groups: [], exclude: false } } },
    }).order,
    [2],
  )
})
