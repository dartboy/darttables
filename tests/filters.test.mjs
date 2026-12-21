import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { view, distinctQuery } from '../src/data.js'
import { sortKey, compareKeys, matches, operators, invalid, listValues } from '../src/filters.js'

const rows = [
  ['ABC', '1'],
  ['abc', '02'],
  ['xyz', '-1.5'],
  ['a%b', ''],
  ['', 'NaN'],
  ['ABC', '1e3'],
  ['Été', '3a'],
]
const rule = (op, value = '', or = false) => ({ op, value, or })
const filter = (groups = [], values = [], exclude = false) => ({ groups, values, exclude })
function run(sheet, options, data = rows) {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE rows(rid INTEGER PRIMARY KEY,c0 TEXT,c1 TEXT)')
    for (const row of data) db.prepare('INSERT INTO rows VALUES(NULL,?,?)').run(...row)
    const { checks, where, args, sql, order } = options ? distinctQuery(sheet, ...options) : view(sheet)
    db.function('sort_key', (v) => sortKey(v, sheet.numericSort))
    db.function('filter_match', (i, v) => Number(checks[i](v)))
    return db
      .prepare(sql || 'SELECT c0,c1 FROM rows' + where + order)
      .all(...args)
      .map((row) => Object.values(row))
  } finally {
    db.close()
  }
}
const sheet = { columns: ['Name', 'Value'] }
test('SQLite and list condition operators agree', () => {
  for (const op of operators) {
    const s = { ...sheet, columnFilters: { 1: filter([{ rules: [rule(op, '1')] }]) } }
    assert.deepEqual(run(s), rows.filter(matches(s)))
  }
  assert(invalid(rule('less than', '3a')))
  assert(!invalid(rule('is blank')))
  const s = { ...sheet, columnFilters: { 1: filter([{ rules: [rule('greater than', '0')] }]) } }
  assert.deepEqual(run(s), [rows[0], rows[1], rows[5]])
})
test('AND before OR at both levels, combined with selections and search', () => {
  const a = rule('contains', 'AB'),
    b = rule('ends with', 'z', true),
    c = rule('equals', 'abc')
  const s = {
    ...sheet,
    columnFilters: {
      0: filter([
        { rules: [a, b, c] },
        { rules: [rule('contains', 'É')], or: true },
        { rules: [rule('ends with', 'é')] },
      ]),
    },
  }
  assert.deepEqual(run(s), [rows[0], rows[1], rows[5], rows[6]])
  assert.deepEqual(run(s), rows.filter(matches(s)))
  s.columnFilters[0].values = ['abc', 'Été']
  assert.deepEqual(run({ ...s, filter: '02' }), [rows[1]])
  assert.deepEqual(run({ ...s, output: true, related: { column: 'Value', value: '3a' } }), [rows[6]])
})
test('facets ignore own filter, keep zero counts, search literal and pasted values', () => {
  const s = { ...sheet, columnFilters: { 0: filter([], ['abc']), 1: filter([], ['02'], true) } }
  for (const search of ['%', ['abc', 'ABC'], 'é', '']) {
    const actual = run(s, [0, search])
    assert.deepEqual(new Map(actual), new Map(listValues(s, rows, 0, search)))
  }
  assert.deepEqual(run(s, [0, ['abc', 'ABC']]), [
    ['ABC', 2],
    ['abc', 0],
  ])
})
test('flag exclusions reject multi-badge rows and use one binding for large sets', () => {
  const data = [
    ['a · b', '1'],
    ['b', '2'],
    ['', '3'],
  ]
  const s = { ...sheet, flags: { column: 'Name' }, columnFilters: { 0: filter([], ['a'], true) } }
  assert.deepEqual(run(s, null, data), data.slice(1))
  assert.deepEqual(run(s, [0, ''], data), [
    ['', 1],
    ['a', 1],
    ['b', 2],
  ])
  s.columnFilters[0] = filter([], Array.from({ length: 40000 }, (_, i) => String(i)).concat('b'))
  assert.deepEqual(run(s, null, data), data.slice(0, 2))
})
test('table expressions constrain column facets and combine with column filters', () => {
  const s = {
    ...sheet,
    tableFilter: [
      {
        rules: [
          { ...rule('starts with', 'a'), column: 0 },
          { ...rule('less than', '0', true), column: 1 },
        ],
      },
      {
        rules: [
          { ...rule('greater than', '1'), column: 1 },
          { ...rule('ends with', 'z', true), column: 0 },
        ],
      },
    ],
  }
  assert.deepEqual(run(s), [rows[1], rows[2], rows[5]])
  assert.deepEqual(run(s), rows.filter(matches(s)))
  s.columnFilters = { 0: filter([], ['xyz']) }
  assert.deepEqual(run(s), [rows[2]])
  assert.deepEqual(run(s), rows.filter(matches(s)))
  assert.deepEqual(run(s, [0, '']), [
    ['ABC', 1],
    ['abc', 1],
    ['xyz', 1],
  ])
  assert.deepEqual(listValues(s, rows, 1, ''), [['-1.5', 1]])
})

test('SQLite and in-memory sorts agree on numeric values, stable ties and blanks', () => {
  const values = ['10', 'B', '2', '', '-1.5', '02', 'a']
  const data = values.map((v, i) => [String(i), v])
  for (const [desc, numericSort, expected] of [
    [false, false, ['-1.5', '02', '10', '2', 'a', 'B', '']],
    [true, false, ['B', 'a', '2', '10', '02', '-1.5', '']],
    [false, true, ['-1.5', '2', '02', '10', 'a', 'B', '']],
  ]) {
    const key = (v) => sortKey(v, numericSort)
    assert.deepEqual(
      values.toSorted((a, b) => compareKeys(key(a), key(b), desc)),
      expected,
    )
    assert.deepEqual(
      run({ ...sheet, sort: 1, desc, numericSort }, null, data).map((row) => row[1]),
      expected,
    )
  }
})

test('cursor pages preserve exact SQLite ordering, blanks, selections and search', () => {
  for (const s of [
    sheet,
    { ...sheet, columnFilters: { 0: filter([], ['absent', 'AAA']), 1: filter([], ['02'], true) } },
  ]) {
    for (const search of ['', 'A', ['', 'ABC', 'absent', 'Été']]) {
      const full = run(s, [0, search])
      const result = []
      for (let i = 0; i < full.length; i++) {
        const next = run(s, [0, search, 1, result.at(-1)?.[0]])
        result.push(...next)
      }
      assert.deepEqual(result, full)
      assert.deepEqual(run(s, [0, search, 1, result.at(-1)?.[0]]), [])
    }
  }
})

test('plain indexed pages seek without a temporary grouping tree', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE rows(c0 TEXT); CREATE INDEX ix ON rows(c0)')
    for (const search of ['', ['abc'], ['abc', 'xyz']]) {
      const { sql, args } = distinctQuery(sheet, 0, search, 201, 'AAA')
      const plan = db
        .prepare('EXPLAIN QUERY PLAN ' + sql)
        .all(...args)
        .map((r) => r.detail)
        .join(' ')
      assert.match(plan, /SEARCH rows USING COVERING INDEX/)
      if (search.length === 1) assert.match(plan, /c0=\?/)
      assert.doesNotMatch(plan, /TEMP B-TREE/)
    }
  } finally {
    db.close()
  }
})

test('native contains preserves literal punctuation, Unicode folding and exact code semantics', () => {
  const data = ['C-001', 'C-001', 'c-001', 'XC-001', '%_?', 'Été', 'İ', 'K', 'ΟΣ', '😀', 'Mix'].map((v) => [
    v,
    '',
  ])
  const all = run(sheet, [0, ''], data)
  for (const needle of ['C-0', '001', '%_', '?', 'été', 'i', 'K', 'ΟΣ', '😀', 'mix']) {
    assert.deepEqual(
      run(sheet, [0, needle], data),
      all.filter(([v]) => v.toLowerCase().includes(needle.toLowerCase())),
    )
  }
  for (const needle of ['C-001', '001', '%_', ['C-001']]) {
    assert.equal(distinctQuery(sheet, 0, needle).checks.length, 0)
  }
  assert.deepEqual(run(sheet, [0, ['C-001']], data), [['C-001', 2]])
})
