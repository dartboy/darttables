import assert from 'node:assert/strict'
import test from 'node:test'
import { pick, indices, combine, covered, size } from '../src/selection.js'

function table(selection, label = '') {
  const { parts } = selection
  return { parts, cols: indices(parts, 1), get: (r, c) => label + String.fromCharCode(65 + c) + (r + 1) }
}
const cells = (...values) => values.reduce((s, [r, c]) => pick(s, [r, c, r, c], 'cells', true), null)

test('detached cells compact both axes and keep holes in display order', () => {
  assert.deepEqual(combine([table(cells([3, 3], [0, 3], [0, 0]))]), {
    text: 'A1\tD1\r\n\tD4',
    count: 3,
    rows: false,
  })
  assert.equal(combine([table(cells([12, 0], [0, 0]))]).text, 'A1\r\nA13')
  assert.deepEqual(combine([table(pick(null, [2, 1, 0, 0]))]), {
    text: 'A1\tB1\r\nA2\tB2\r\nA3\tB3',
    count: 3,
    rows: true,
  })
})
test('combine grids by absolute filtered positions including later pages', () => {
  const data = combine([
    table(cells([1, 0]), 'L'),
    table(cells([104, 2]), 'M'),
    table(cells([1, 0], [140, 0]), 'R'),
  ])
  assert.equal(data.text, 'LA2\t\tRA2\r\n\tMC105\t\r\n\t\tRA141')
  assert.equal(data.count, 4)
})
test('column exceptions stay compact and toggle cleanly across pages', () => {
  const column = [0, 2, 999999, 2]
  const initial = pick(null, column, 'column')
  const except = pick(initial, [200, 2, 200, 2], 'cells', true)
  assert.equal(size(except.parts), 999999)
  assert.equal(except.parts.length, 2)
  assert.equal(covered(except.parts, column), false)
  const again = pick(except, [200, 2, 200, 2], 'cells', true)
  assert.ok(covered(again.parts, column))
  assert.equal(pick(again, column, 'column', true).parts.length, 0)
})
test('intersecting rows and columns copy once and preserve selected blanks', () => {
  const selected = pick(pick(null, [0, 0, 2, 0], 'column'), [1, 0, 1, 2], 'row', true)
  assert.equal(size(selected.parts), 5)
  const grid = table(selected)
  grid.get = (r, c) => (r === 0 ? '' : String(c))
  assert.deepEqual(combine([grid]), { text: '\t\t\r\n0\t1\t2\r\n0\t\t', rows: true, count: 3 })
})
