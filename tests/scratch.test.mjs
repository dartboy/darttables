import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clipboardRows,
  listRows,
  previewComparison,
  comparison,
  tableComparison,
  describe,
  deduplicate,
  headings,
  letters,
  scratchData,
} from '../src/scratch.js'
import { routeHash, resolveRoute } from '../src/routes.js'
import { rangeText } from '../src/range.js'

test('spreadsheet paste preserves text, quotes, commas, empty cells and mixed widths', () => {
  assert.deepEqual(clipboardRows('00042'), [['00042']])
  assert.deepEqual(clipboardRows('a,b\t\t03\r\n"line\r\nbreak"\t"say ""yes"""\r\n'), [
    ['a,b', '', '03'],
    ['line\nbreak', 'say "yes"', ''],
  ])
  const rows = [['a\tb'], [''], ['012'], ['new\nline']]
  assert.deepEqual(clipboardRows(rangeText([0, 0, 3, 0], (r, c) => rows[r][c])), rows)
  assert.throws(() => clipboardRows(' \t\n'))
  assert.throws(() => clipboardRows('x\t'.repeat(1901)))
})
test('header promotion preserves first row and restores manual headings', () => {
  assert.deepEqual(letters(28).slice(-3), ['Z', 'AA', 'AB'])
  assert.deepEqual(headings([' A ', 'a', '']), ['A', 'a (2)', 'C'])
  const original = [
    ['Name', 'Age'],
    ['Ann', '07'],
  ]
  const first = scratchData({ op: 'header', inputs: [{ columns: ['Person', 'Years'], manual: true }] }, () =>
    original.slice(),
  )
  assert.deepEqual(first.meta.columns, original[0])
  const restored = scratchData({ op: 'header', inputs: [first.meta] }, () => first.rows)
  assert.deepEqual(restored.rows, original)
  assert.deepEqual(restored.meta.columns, ['Person', 'Years'])
})
test('list statistics, comparison and deduplication agree on normalized keys', () => {
  const left = [[' A '], ['a'], ['a-b'], ['A_B'], [' ']]
  assert.deepEqual(describe(left, 1), { count: 5, values: 4, unique: 3 })
  assert.deepEqual(deduplicate(left), [[' A '], ['a-b'], ['A_B']])
  const right = [['A'], ['B'], ['b']]
  const result = comparison(
    [
      { name: 'Local', custom: true },
      { name: 'Remote', custom: true },
    ],
    [left, right],
  )
  assert.deepEqual(result.counts, [1, 2, 1])
  assert.deepEqual(result.rows, [
    [' A ', 'In both'],
    ['a-b', 'Not in Remote'],
    ['A_B', 'Not in Remote'],
    ['B', 'Not in Local'],
  ])
  assert.deepEqual(comparison([{}, {}], [left, right]).flags, [
    'In both',
    'Not in Pasted list 2',
    'Not in Pasted list 1',
  ])
  assert.deepEqual(
    deduplicate([
      ['a', 'b'],
      ['A', 'b'],
      ['a', 'b'],
    ]),
    [
      ['a', 'b'],
      ['A', 'b'],
    ],
  )
})
test('scratch routes identify a paste or its history', () => {
  for (const route of [
    { page: 'Scratchpad' },
    { page: 'Scratchpad', entry: '123' },
    { page: 'Scratchpad', tab: 'History' },
  ])
    assert.deepEqual(resolveRoute(routeHash(route), {}), route)
})

test('editing a list preserves headers and allows deleting every value', () => {
  const meta = { columns: ['Customer'], first: ['Customer'], name: 'Subscribers', custom: true }
  const edit = (text) => scratchData({ op: 'list', inputs: [meta], text })
  assert.deepEqual(edit(''), { rows: [], meta })
  assert.deepEqual(edit('001\n001\n\n"line\nbreak"\n'), {
    rows: [['001'], ['001'], [''], ['line\nbreak']],
    meta,
  })
  assert.throws(() => listRows('a\tb'), /one column/)
})

test('live preview keeps membership counts independent of result sorting and filters', () => {
  const tables = [
    {},
    {},
    {
      sort: 0,
      desc: true,
      offset: 100,
      columnFilters: { 1: { values: ['Not in Pasted list 2'], exclude: false, groups: [] } },
    },
  ]
  const preview = previewComparison(tables, 0, 'A\nb\nB\nc\n', [['a'], ['d']])
  assert.deepEqual(preview.rows, [
    [3, 'c', 'Not in Pasted list 2'],
    [2, 'b', 'Not in Pasted list 2'],
  ])
  assert.deepEqual(preview.counts, [1, 2, 1])
  assert.equal(preview.offset, 0)
  assert.equal(preview.stats.values, 4)
  assert.deepEqual(previewComparison(tables, 1, '', [['x']]).counts, [0, 1, 0])
  assert.deepEqual(previewComparison(tables, 0, '', []).rows, [])
})

test('table comparison pairs duplicate keys in order and leaves blanks and excess rows missing', () => {
  const [a, b] = tableComparison(
    [
      { columns: ['Item', 'ID', 'Cost'], matchColumn: 1, count: 4 },
      { columns: ['Code', 'item', 'Stock'], count: 3 },
    ],
    [
      ['Apple', ' A ', '1'],
      ['Pear', 'a', '2'],
      ['Plum', 'a', '3'],
      ['Cherry', '', '4'],
    ],
    [
      ['a', 'Apple', '6'],
      ['A', 'pear', '7'],
      ['', 'Cherry', '8'],
    ],
  )
  assert.deepEqual([...a], [1, 1, 0, 2, 1, 0, 0, 0, 0, 0, 0, 0])
  assert.deepEqual([...b], [1, 1, 0, 1, 2, 0, 0, 0, 0])
})
