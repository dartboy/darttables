import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../tools/fixtures.mjs'
import { openBook } from '../src/book/model.js'
for (const f of ['xlsx', 'ods'])
  test('lazy ' + f, () => {
    const b = openBook(fixture(f), f)
    assert.equal(b.viewport(0, [2], [1]).cells[0].text, 'Nick')
    assert.equal(b.sheets[1].cells.size, 0)
    assert.equal(b.viewport(1, [1], [1]).cells[0].text, 'Second')
    assert.throws(() => openBook(new Uint8Array(4), f))
  })
import { axis } from '../src/book/axis.js'
import { display } from '../src/book/styles.js'
test('hidden, frozen and variable dimensions and formatted values', () => {
  const ax = axis(
    100,
    24,
    [
      [2, 2, 0],
      [3, 3, 50],
    ],
    1,
  )
  assert.deepEqual(ax.visible(0, 60), [1, 3])
  assert.deepEqual(ax.visible(74, 48), [1, 4, 5])
  for (const [format, value, text] of [
    ['00000', 42, '00042'],
    ['0%', 0.12, '12%'],
    ['yyyy-mm-dd', 45292, '2024-01-01'],
  ])
    assert.equal(display({ styles: [{ format }] }, { style: 0, value }), text)
})
import { fromODF, toODF } from '../src/book/formula.js'
import { key } from '../src/book/core.js'
test('formulas, dependencies, missing caches and errors', () => {
  const b = openBook(fixture('xlsx'), 'xlsx'),
    s = b.ensure(0)
  function calc(formula) {
    s.cells.set(3, { formula: '=' + formula, value: 9 })
    b.invalidate(['0:3'])
    return b.calculate(0, 1, 3)
  }
  for (const [expr, value] of Object.entries({
    'A2&" Smith"': 'Nick Smith',
    'CONCAT(A2,"!")': 'Nick!',
    'SUM($B$1:B2)*2': 6,
    "'More'!A1": 'Second',
    'IFERROR(1/0,5)': 5,
    '1/0': '#DIV/0!',
    C1: '#CIRC!',
    'TEXT(B2,"00000")': '00002',
    'TEXTJOIN("-",TRUE,A1:A2)': 'Name-Nick',
    'COUNTIF(B1:B2,">1")': 1,
    'SUMIFS(B1:B2,A1:A2,"Nick")': 2,
    'XLOOKUP("Nick",A1:A2,B1:B2)': 2,
    'VLOOKUP("Nick",A1:B2,2,FALSE)': 2,
    'INDEX(A1:A2,MATCH(2,B1:B2,0))': 'Nick',
    'ROUND(-1.25,1)': -1.3,
    'YEAR(DATE(2024,1,1))': 2024,
    'IF(TRUE,UPPER(A2),1/0)': 'NICK',
    '2^3+10%': 8.1,
  }))
    assert.equal(calc(expr).value, value, expr)
  assert.equal(calc('UNKNOWN(A1)').stale, true)
  s.cells.set(4, { formula: '=C1', value: 123 })
  assert.equal(b.calculate(0, 1, 4).stale, true)
  assert.equal(calc('A2').value, 'Nick')
  s.cells.get(key(2, 1)).value = 'John'
  b.invalidate(['0:' + key(2, 1)])
  assert.equal(b.calculate(0, 1, 4).value, 'John')
  const formula = '=SUM($A$1:B2,More!A1)&"!"'
  assert.equal(fromODF(toODF(formula)), formula)
})
import { tableWriter } from '../src/book/export.js'
import { extract } from '../src/book/extract.js'
for (const f of ['xlsx', 'ods'])
  test('table export and independent snapshot ' + f, () => {
    const w = tableWriter(f)
    const rows = [
      ['Name', 'ID'],
      ['a  b & <c>\nZ', '=not a formula'],
      ['', '00042'],
    ]
    w.append(rows)
    const b = openBook(w.finish(), f)
    const data = extract(b, { i: 0, area: 'A1:B3', header: 1 })
    b.sheets[0].cells.clear()
    assert.deepEqual(data.rows, rows)
  })
import { saveCopy } from '../src/book/save.js'
import { editor } from '../src/book/edit.js'
import { pack } from '../src/book/export.js'
for (const f of ['xlsx', 'ods'])
  test('edited package preserves unrelated parts ' + f, () => {
    const b = openBook(fixture(f), f)
    editor(b)([
      [
        { i: 0, r: 2, c: 1, input: 'J & K' },
        { i: 0, r: 2, c: 3, input: '=A2&" Smith"' },
      ],
    ])
    const { bytes } = saveCopy(b)
    const copy = openBook(bytes, f)
    const s = copy.ensure(0)
    assert.equal(s.cells.get(key(2, 3)).value, 'J & K Smith')
    assert.equal(s.cells.get(key(2, 3)).formula, '=A2&" Smith"')
    assert.equal(copy.viewport(1, [1], [1]).cells[0].text, 'Second')
    for (const name of b.zip.parts.keys())
      if (name !== s.path) assert.deepEqual(copy.zip.read(name), b.zip.read(name))
  })
test('conditional styles and stale save acknowledgement', () => {
  const b = openBook(fixture('xlsx'), 'xlsx')
  const files = Object.fromEntries([...b.zip.parts.keys()].map((k) => [k, b.zip.xml(k)]))
  const path = b.sheets[0].path
  files[path] = files[path].replace(
    '</worksheet>',
    '<conditionalFormatting sqref="B1:B2"><cfRule type="cellIs" operator="greaterThan" dxfId="0"><formula>1</formula></cfRule></conditionalFormatting></worksheet>',
  )
  files['xl/styles.xml'] =
    '<styleSheet><dxfs><dxf><font><color rgb="FFFF0000"/></font></dxf></dxfs></styleSheet>'
  const book = openBook(pack(files), 'xlsx')
  assert.equal(book.viewport(0, [2], [2]).cells[0].css.color, '#FF0000')
  editor(book)([[{ i: 0, r: 2, c: 1, input: '=UNKNOWN(1)' }]])
  assert.equal(saveCopy(book).stale, true)
  assert.ok(saveCopy(book, true).bytes)
})
test('sparse layout, first visible sheet, styles, shared strings and raw values', () => {
  const b = openBook(fixture('xlsx'), 'xlsx')
  const files = Object.fromEntries([...b.zip.parts.keys()].map((k) => [k, b.zip.xml(k)]))
  files['xl/workbook.xml'] = files['xl/workbook.xml'].replace('name="People"', 'name="People" state="hidden"')
  files['xl/sharedStrings.xml'] = '<sst><si><t>Code</t></si></sst>'
  files['xl/styles.xml'] =
    '<styleSheet><numFmts><numFmt numFmtId="166" formatCode="00000"/></numFmts><cellXfs><xf/><xf numFmtId="166"/></cellXfs></styleSheet>'
  files[b.sheets[1].path] =
    '<worksheet><sheetViews><sheetView><pane xSplit="1" ySplit="2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" hidden="1"/></cols><sheetData><row r="2"><c r="C2" t="s"><v>0</v></c></row><row r="4" ht="30"><c r="C4" s="1"><v>42</v></c></row></sheetData><mergeCells><mergeCell ref="C2:D2"/></mergeCells></worksheet>'
  const book = openBook(pack(files), 'xlsx')
  assert.equal(book.first, 1)
  const { layout } = book.ensure(1)
  assert.deepEqual(layout.freeze, [2, 1])
  assert.deepEqual(layout.merges, [[2, 3, 2, 4]])
  assert.equal(layout.w[0][2], 0)
  assert.equal(layout.h[0][2], 40)
  const options = { i: 1, area: 'C1:C4', header: 2 }
  assert.deepEqual(extract(book, options).rows, [['Code'], [''], ['00042']])
  assert.equal(extract(book, { ...options, raw: true }).rows[2][0], '42')
})
test('ODS repeated gaps, conditional style, panes and OpenFormula translation', () => {
  const book = openBook(
    pack({
      'settings.xml':
        '<config:config-item-map-entry config:name="Sheet"><config:config-item config:name="VerticalSplitMode">2</config:config-item><config:config-item config:name="VerticalSplitPosition">1</config:config-item></config:config-item-map-entry>',
      'content.xml':
        '<office:document-content><office:automatic-styles><style:style style:name="base"><style:map style:condition="cell-content()&gt;2" style:apply-style-name="big"/></style:style><style:style style:name="big"><style:text-properties fo:color="#ff0000"/></style:style></office:automatic-styles><office:body><table:table table:name="Sheet"><table:table-row><table:table-cell table:number-columns-repeated="4"/><table:table-cell table:style-name="base" table:formula="of:=SUM([.A1:.D1])"/></table:table-row></table:table></office:body></office:document-content>',
    }),
    'ods',
  )
  assert.equal(book.ensure(0).layout.freeze[0], 1)
  editor(book)([
    [
      { i: 0, r: 1, c: 2, input: '3' },
      { i: 0, r: 1, c: 4, input: '5' },
    ],
  ])
  const copy = openBook(saveCopy(book).bytes, 'ods')
  const cell = copy.viewport(0, [1], [5]).cells[0]
  assert.equal(cell.value, 8)
  assert.equal(cell.css.color, '#ff0000')
})
test('text, numeric, logical, conditional and date function coverage', () => {
  const b = openBook(fixture('ods'), 'ods'),
    s = b.ensure(0)
  const cases = {
    'CONCATENATE("A","B")': 'AB',
    'LEFT(A2,2)': 'Ni',
    'RIGHT(A2,2)': 'ck',
    'MID(A2,2,2)': 'ic',
    'LEN(A2)': 4,
    'TRIM(" A  B ")': 'A B',
    'LOWER(A2)': 'nick',
    'SUBSTITUTE(A2,"N","R")': 'Rick',
    'AVERAGE(B1:B2)': 1.5,
    'MIN(B1:B2)': 1,
    'MAX(B1:B2)': 2,
    'COUNT(A1:B2)': 2,
    'COUNTA(A1:B2)': 4,
    'COUNTBLANK(A1:B3)': 2,
    'IFS(FALSE,1,TRUE,2)': 2,
    'AND(TRUE,NOT(FALSE))': true,
    'OR(FALSE,TRUE)': true,
    'SUMIF(A1:A2,"Nick",B1:B2)': 2,
    'COUNTIFS(B1:B2,">=1",A1:A2,"Nick")': 1,
    'ROUNDUP(-1.21,1)': -1.3,
    'ROUNDDOWN(-1.29,1)': -1.2,
    'ABS(-1)': 1,
    'INT(-1.2)': -2,
    'MOD(-1,3)': 2,
    'VALUE("25%")': 0.25,
    'MONTH(DATE(2024,2,29))': 2,
    'DAY(DATE(2024,2,29))': 29,
    'NOW()>=TODAY()': true,
    '2*3-4/2+1': 5,
  }
  for (const [expr, expected] of Object.entries(cases)) {
    s.cells.set(3, { formula: '=' + expr })
    b.invalidate(['0:3'])
    assert.equal(b.calculate(0, 1, 3).value, expected, expr)
  }
})
test('reject malformed archives, DTDs and oversized repeated ranges', () => {
  const bytes = fixture('xlsx')
  bytes[0] = 0
  assert.throws(() => openBook(bytes, 'xlsx'))
  assert.throws(() =>
    openBook(pack({ 'content.xml': '<!DOCTYPE foo><table:table table:name="bad"/>' }), 'ods'),
  )
  assert.throws(() =>
    openBook(
      pack({
        'content.xml':
          '<table:table table:name="bad"><table:table-row table:number-rows-repeated="999999999"/></table:table>',
      }),
      'ods',
    ).ensure(0),
  )
})
