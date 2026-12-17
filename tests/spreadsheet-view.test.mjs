import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../tools/fixtures.mjs'
import { openBook } from '../src/book/model.js'
import { editor } from '../src/book/edit.js'
import { saveCopy } from '../src/book/save.js'
import { convertedWorkbook, tableWriter } from '../src/book/export.js'
import { projectLayout } from '../src/book/axis.js'
import { query } from '../src/book/query.js'
import { key } from '../src/book/core.js'
import { darkStyle, palette } from '../src/book/colors.js'

for (const f of ['xlsx', 'ods']) {
  test('width history, original coordinates and intact formulas ' + f, () => {
    const b = openBook(fixture(f), f),
      apply = editor(b)
    const history = [
      [{ i: 0, r: 2, c: 2, input: '=1+2' }],
      [
        { i: 0, c: 1, width: 145 },
        { i: 1, c: 3, width: 180 },
      ],
    ]
    apply(history)
    const view = { header: 1, filter: 'Nick' }
    assert.deepEqual(query(b, { i: 0, view }).order, [1, 2])
    const saved = openBook(saveCopy(b).bytes, f)
    assert.equal(saved.calculate(0, 2, 2).formula, '=1+2')
    assert.equal(saved.calculate(0, 2, 2).value, 3)
    assert.ok(Math.abs(saved.ensure(0).layout.w[0][2] - 145) < 0.001)
    assert.ok(Math.abs(saved.ensure(1).layout.w.at(-1)[2] - 180) < 0.001)
    apply(history, 1)
    assert.deepEqual(b.ensure(0).layout.w, openBook(fixture(f), f).ensure(0).layout.w)
    apply(history)
    assert.equal(b.ensure(0).layout.w.at(-1)[2], 145)
    if (f === 'ods') {
      const x = openBook(convertedWorkbook(b), 'xlsx')
      assert.equal(x.sheets.length, 2)
      assert.equal(x.calculate(0, 2, 2).formula, '=1+2')
      assert.equal(x.calculate(1, 1, 1).value, 'Second')
      assert.ok(Math.abs(x.ensure(0).layout.w[0][2] - 145) < 0.001)
    }
  })
  test('formula facets, numeric predicates and cross-sheet edits ' + f, () => {
    const b = openBook(fixture(f), f),
      apply = editor(b)
    const history = [
      [
        { i: 0, r: 2, c: 2, input: '=More!B1/100' },
        { i: 1, r: 1, c: 2, input: '42' },
      ],
    ]
    apply(history)
    const v = b.ensure(0).cells.get(key(2, 2))
    v.style = 4
    b.styles[4] = { format: '0%' }
    const view = { header: 1, tableFilter: [{ rules: [{ column: 1, op: 'greater than', value: '0.3' }] }] }
    assert.deepEqual(query(b, { i: 0, view, action: 'values', column: 1, search: ['42%'] }), [['42%', 1]])
    assert.deepEqual(query(b, { i: 0, view, action: 'column', column: 1 }), [['42%']])
    assert.deepEqual(query(b, { i: 0, view, action: 'results' }).rows[1], ['Nick', '42%'])
    assert.deepEqual(query(b, { i: 0, view: { ...view, filter: 'More!' } }).order, [1])
    assert.deepEqual(query(b, { i: 0, view: { ...view, filter: '42%' } }).order, [1, 2])
    apply([...history, [{ i: 1, r: 1, c: 2, input: '10' }]])
    assert.deepEqual(query(b, { i: 0, view }).order, [1])
    assert.equal(query(b, { i: 0, view, action: 'projection' }).rows[1][1], '10%')
  })
}
test('retain matching sections, sort within blocks, leave source unchanged', () => {
  const w = tableWriter('xlsx')
  w.append([
    ['ID', 'Name'],
    ['Group A', ''],
    ['3', 'Charlie'],
    ['2', 'Bravo'],
    ['Group B', ''],
    ['1', 'Alpha'],
    ['', 'Detail'],
  ])
  const b = openBook(w.finish(), 'xlsx'),
    s = b.ensure(0)
  b.styles[1] = { css: { fontWeight: 'bold' } }
  for (const r of [2, 5]) s.cells.get(key(r, 1)).style = 1
  s.layout.merges = [[6, 1, 7, 1]]
  const run = (extras) => query(b, { i: 0, view: { header: 1, ...extras } }).order
  const all = query(b, { i: 0, view: { header: 1 } })
  assert.equal(all.count, 4)
  assert.equal(all.total, 4)
  const filtered = query(b, { i: 0, view: { header: 1, filter: 'detail' } })
  assert.equal(filtered.count, 4)
  assert.equal(filtered.total, 1)
  assert.deepEqual(run({ sort: 0 }), [1, 2, 4, 3, 5, 6, 7])
  assert.deepEqual(run({ sort: 0, global: true }), [1, 6, 7, 4, 3])
  assert.deepEqual(run({ filter: 'detail' }), [1, 5, 6, 7])
  assert.deepEqual(run({ filter: 'detail', sections: false }), [1, 6, 7])
  assert.deepEqual(projectLayout(s.layout, run({ filter: 'detail' })).merges, [[3, 1, 4, 1]])
  assert.equal(b.calculate(0, 3, 2).value, 'Charlie')
})
test('theme, indexed colors, tint and display-only dark mode', () => {
  const color = palette(
    { xml: () => '<theme><clrScheme><accent1><srgbClr val="336699"/></accent1></clrScheme></theme>' },
    '<styleSheet><indexedColors><rgbColor rgb="FF5E88B1"/></indexedColors></styleSheet>',
  )
  assert.equal(color({ theme: 4 }), '#336699')
  assert.equal(color({ theme: 4, tint: 1 }), '#ffffff')
  const style = { color: '#000000', backgroundColor: color({ indexed: 0 }) }
  assert.notEqual(darkStyle(style).backgroundColor, style.backgroundColor)
  assert.equal(style.backgroundColor, '#5E88B1')
})
test('unsupported formulas use cached results and flag the filtered view', () => {
  const b = openBook(fixture('xlsx'), 'xlsx')
  const v = b.ensure(0).cells.get(key(2, 1))
  v.formula = '=UNSUPPORTED()'
  const view = { filter: 'Nick' }
  assert.deepEqual(query(b, { i: 0, view }).order, [2])
  assert.equal(query(b, { i: 0, view }).stale, true)
  assert.equal(query(b, { i: 0, view, action: 'results' }).stale, true)
  assert.equal(b.calculate(0, 2, 1).formula, v.formula)
})
test('dark mode keeps text legible over black and light highlights', () => {
  const luminance = (hex) =>
    [1, 3, 5].reduce((total, index, i) => {
      const n = parseInt(hex.slice(index, index + 2), 16) / 255
      return total + [0.2126, 0.7152, 0.0722][i] * (n <= 0.04 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
    }, 0)
  for (const fill of ['#000000', '#ffffff', '#5e88b1', '#d3d3d3', '#ffff00']) {
    const { color, backgroundColor } = darkStyle({ backgroundColor: fill, color: '#000000' })
    assert.ok((luminance(color) + 0.05) / (luminance(backgroundColor) + 0.05) >= 4.5)
  }
})

test('cell colors use effective fills and combine with values after reordering', () => {
  const writer = tableWriter('xlsx')
  writer.append([
    ['Name', 'Score'],
    ['A', '1'],
    ['B', '2'],
    ['C', '3'],
    ['D', '4'],
  ])
  const book = openBook(writer.finish(), 'xlsx')
  const s = book.ensure(0)
  book.styles[1] = { css: { backgroundColor: '#FF0000' } }
  book.styles[2] = { css: { backgroundColor: '#00ff00' } }
  s.cells.get(key(1, 2)).style = 2
  for (const r of [2, 3, 4]) s.cells.get(key(r, 2)).style = 1
  s.cells.get(key(4, 2)).value = 3
  book.diff = [{ backgroundColor: '#0000ff' }]
  s.rules.push({ areas: [[4, 2, 4, 2]], op: 'equal', values: ['3'], style: 0 })
  const run = (colors, extras = {}, values = []) =>
    query(book, {
      i: 0,
      view: {
        header: 1,
        columnOrder: [1, 0],
        columnFilters: { 0: { colors, values, exclude: false, groups: [] } },
      },
      ...extras,
    })
  assert.deepEqual(run([''], { action: 'colors', column: 0 }), ['#ff0000', '#0000ff'])
  assert.deepEqual(run([], { action: 'colors', column: 1 }), [])
  assert.deepEqual(run(['']).order, [1, 5])
  assert.deepEqual(run(['#ff0000', '#0000ff']).order, [1, 2, 3, 4])
  assert.deepEqual(run(['#ff0000', '']).order, [1, 2, 3, 5])
  assert.deepEqual(run(['#ff0000'], {}, ['1', '4']).order, [1, 2])
  assert.deepEqual(run(['#0000ff'], { action: 'values', column: 1, search: '' }), [['C', 1]])
})
