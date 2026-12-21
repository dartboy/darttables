import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { facetValues, importCounts, invalidateFacets } from '../src/facets.js'

test('imported dictionaries respect binary order, context, revisions and partial pages', async () => {
  const db = new DatabaseSync(':memory:')
  const query = (sql, args = []) =>
    db
      .prepare(sql)
      .all(...args)
      .map(Object.values)
  const run = (sql, args = []) => db.prepare(sql).run(...args)
  const sheet = { id: 'import', count: 50000, columns: ['Name', 'Code'] }
  const counts = importCounts(2)
  const load = (overrides = {}) =>
    facetValues({ sheet, column: 0, search: '', limit: 201, ...overrides }, query, run, (checks) => {
      if (checks.length) db.function('filter_match', (i, v) => Number(checks[i](v)))
    })
  try {
    run('CREATE TABLE rows(c0 TEXT,c1 TEXT)')
    for (let i = 0; i < 50000; i++) {
      const row = [['É', '😀', '\ue000', ''][i % 4], String(i)]
      counts.add(row)
      run('INSERT INTO rows VALUES(?,?)', row)
    }
    counts.save(query, run)
    assert.deepEqual(query('SELECT col FROM filter_counts'), [['c0']])
    const expected = [
      ['', 12500],
      ['É', 12500],
      ['\ue000', 12500],
      ['😀', 12500],
    ]
    assert.deepEqual(await load(), expected)
    assert.deepEqual(await load({ search: 'é' }), [expected[1]])
    assert.deepEqual(await load({ search: ['😀', ''] }), [expected[0], expected[3]])
    const filtered = {
      ...sheet,
      columnFilters: { 1: { values: ['0'], groups: [] }, 0: { values: ['lost'], groups: [] } },
    }
    assert.deepEqual(await load({ sheet: filtered }), [
      ['lost', 0],
      ['É', 1],
    ])
    const first = await load({ sheet: filtered, column: 1, limit: 2 })
    assert.deepEqual(first, [['0', 0]])
    const small = { ...sheet, id: 'no-index', count: 49999 }
    const page = await load({ sheet: small, column: 1, limit: 2 })
    assert.deepEqual(page, [
      ['0', 1],
      ['1', 1],
    ])
    assert.deepEqual(await load({ sheet: small, column: 1, limit: 2, after: '1' }), [
      ['10', 1],
      ['100', 1],
    ])
    run('BEGIN')
    invalidateFacets(query, run)
    run("UPDATE rows SET c0='new' WHERE c1='0'")
    run('ROLLBACK')
    assert.deepEqual(await load(), expected)
    run('BEGIN')
    invalidateFacets(query, run)
    run("UPDATE rows SET c0='new' WHERE c1='0'")
    run('COMMIT')
    assert.deepEqual(await load({ search: 'new' }), [['new', 1]])
    assert.deepEqual(await load({ search: 'é' }), [['É', 12499]])
  } finally {
    db.close()
  }
})

test('index preparation respects quota and per-dataset limits and restores page limits', async () => {
  const db = new DatabaseSync(':memory:')
  const query = (sql, args = []) =>
    db
      .prepare(sql)
      .all(...args)
      .map(Object.values)
  const run = (sql, args = []) => db.prepare(sql).run(...args)
  const sheet = { id: 'budget', columns: ['A', 'B', 'C'], count: 50000 }
  const load = (column, limit) => facetValues({ sheet, column, limit, search: '' }, query, run, () => {})
  let quota = 100
  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value: { estimate: async () => ({ quota, usage: 0 }) },
  })
  try {
    db.exec(`CREATE TABLE rows(c0 TEXT,c1 TEXT,c2 TEXT);
      WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n<50000)
      INSERT INTO rows SELECT n,n,n FROM ids`)
    const original = query('PRAGMA max_page_count')
    const indexes = () => query("SELECT name FROM sqlite_schema WHERE type='index' ORDER BY name")
    assert.deepEqual(await load(0, 1), [['1', 1]])
    assert.deepEqual(indexes(), [])
    quota = 100000000
    for (const column of [0, 1, 2])
      assert.deepEqual(await load(column, 2), [
        ['1', 1],
        ['10', 1],
      ])
    assert.deepEqual(indexes(), [['filter_idx_c0'], ['filter_idx_c1']])
    assert.deepEqual(query('PRAGMA max_page_count'), original)
  } finally {
    delete navigator.storage
    db.close()
  }
})

test('refinements reuse only complete contains results for the same view and revision', async () => {
  const db = new DatabaseSync(':memory:')
  let scans = 0
  const query = (sql, args = []) => {
    if (sql.includes('FROM rows')) scans++
    return db
      .prepare(sql)
      .all(...args)
      .map(Object.values)
  }
  const sheet = { id: 'refine', columns: ['Code', 'Group'], count: 4 }
  const load = (search, options = {}) =>
    facetValues(
      { sheet, column: 0, limit: 3, search, ...options },
      query,
      () => {},
      () => {},
    )
  try {
    db.exec(
      "CREATE TABLE rows(c0 TEXT,c1 TEXT); INSERT INTO rows VALUES('ABC','1'),('ABCD','2'),('ABD','2'),('XYZ','1')",
    )
    assert.equal((await load('a')).length, 3)
    assert.deepEqual(await load('abc'), [
      ['ABC', 1],
      ['ABCD', 1],
    ])
    assert.equal(scans, 2)
    assert.deepEqual(await load('AbCd', { limit: undefined }), [['ABCD', 1]])
    assert.deepEqual(await load('abcde'), [])
    assert.equal(scans, 2)
    assert.deepEqual(await load(['ABC']), [['ABC', 1]])
    assert.deepEqual(await load('abcd', { sheet: { ...sheet, filter: '1' } }), [])
    assert.equal(scans, 4)
    db.exec("UPDATE rows SET c0='changed' WHERE c0='ABCD'; PRAGMA user_version=1")
    assert.deepEqual(await load('abcd'), [])
    assert.equal(scans, 5)
    assert.deepEqual(await load('abcdx'), [])
    assert.equal(scans, 5)
  } finally {
    db.close()
  }
})
