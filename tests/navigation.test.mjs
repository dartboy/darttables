import { test } from 'node:test'
import assert from 'node:assert/strict'
import { routeHash, resolveRoute } from '../src/routes.js'
import { bounds, rangeText, selectionStyle } from '../src/range.js'
const file = 'a % #.ts'
const output = { id: 'o' }
const run = { created: 12, file, outputs: [output] }
const state = {
  active: 'a',
  sheets: [{ id: 'a' }, { id: 'b', closed: true }],
  books: [{ id: 'c', first: 0, sheets: [{}, { hidden: true }, {}] }],
  catalog: { [file]: { name: 'Example' } },
  runs: [run],
}
test('Round-trip document, workflow and legacy run routes', () => {
  for (const route of [
    { page: 'Settings' },
    { page: 'About' },
    { page: 'Workbook', active: 'a' },
    { page: 'Workbook', active: 'c', index: 2 },
    { page: file, tab: 'Sources' },
    { page: file, tab: 'Run', run, output },
    { page: 'History', run, output },
  ]) {
    const hash = routeHash(route)
    assert.equal(routeHash(resolveRoute(hash, state)), hash)
  }
})
test('Invalid routes recover without opening hidden or closed documents', () => {
  for (const hash of ['', '#/tables/gone', '#/workflows/%zz/run', '#/workflows/constructor/run'])
    assert.equal(resolveRoute(hash, state).active, 'a')
  assert.equal(resolveRoute('#/tables/b', state).page, 'Closed sheets')
  assert.equal(resolveRoute('#/books/c/sheets/1', state).index, 0)
  assert.equal(resolveRoute('#/history/12/outputs/gone', state).output, undefined)
})
test('Range copy preserves display order and escapes spreadsheet delimiters', () => {
  const rows = [
    ['001', 'a\tb'],
    ['', '"x"\ny'],
  ]
  for (const sel of [
    [0, 0, 1, 1],
    [1, 1, 0, 0],
    [0, 1, 1, 0],
    [1, 0, 0, 1],
  ]) {
    assert.deepEqual(bounds(sel), [0, 0, 1, 1])
    assert.equal(
      rangeText(sel, (a, b) => rows[a][b]),
      '001\t"a\tb"\r\n\t"""x""\ny"',
    )
    assert.ok(selectionStyle(sel, 1, 0).boxShadow)
    assert.deepEqual(selectionStyle(sel, 2, 0), {})
  }
})
