import test from 'node:test'
import assert from 'node:assert/strict'
import { transformNumber } from '../src/numbers.js'
import { fixture } from '../tools/fixtures.mjs'
import { openBook } from '../src/book/model.js'
import { editor } from '../src/book/edit.js'
import { query } from '../src/book/query.js'
import { saveCopy } from '../src/book/save.js'
import { key } from '../src/book/core.js'
import { display } from '../src/book/styles.js'

test('grouping and fractional digits are independent and precision safe', () => {
  assert.equal(transformNumber('1,000,000,001', 'strip'), '1000000001')
  assert.equal(transformNumber('-001,234,567,890,123,456,789.00', 'strip'), '-001234567890123456789.00')
  assert.equal(transformNumber('-1,234.99', 'truncate'), '-1,234')
  assert.equal(transformNumber('-.99', 'truncate'), '0')
  for (const value of ['1,2', 'abc.12', '1/2/24', '', '=1.2', '1.2.3', null]) {
    for (const operation of ['truncate', 'strip']) assert.equal(transformNumber(value, operation), value)
  }
})

test('worksheet actions use raw numeric precision, preserve formulas and support undo', () => {
  const book = openBook(fixture('xlsx'), 'xlsx')
  const sheet = book.ensure(0)
  book.styles[1] = { format: '#,##0.00', css: {} }
  const amount = sheet.cells.get(key(2, 2))
  Object.assign(amount, { value: 1234.999, style: 1 })
  Object.assign(sheet.cells.get(key(1, 2)), { formula: '=1.5', value: 1.5 })
  const apply = editor(book)
  const action = (operation) => query(book, { i: 0, action: 'transform', cols: [2], operation })
  const text = () => display(book, sheet.cells.get(key(2, 2)))
  assert.equal(text(), '1,235.00')
  const strip = action('strip')
  apply([strip])
  assert.equal(text(), '1234.999')
  const truncate = action('truncate')
  assert.equal(truncate.length, 1)
  apply([strip, truncate])
  assert.equal(text(), '1234')
  const saved = openBook(saveCopy(book).bytes, 'xlsx')
  assert.equal(saved.calculate(0, 2, 2).value, 1234)
  apply([])
  assert.equal(text(), '1,235.00')
})
