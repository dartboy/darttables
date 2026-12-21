import { zipSync, strToU8 } from 'fflate'
import { randomBytes } from 'node:crypto'
import { tableWriter } from '../src/book/export.js'
import { archive } from '../src/book/core.js'

// Start with a complete package and add a second worksheet. The large case
// uses high-entropy identifiers so ZIP compression cannot trivialize the test.
export function fixture(format, large = false, extraRows = 60000) {
  const x = format === 'xlsx'
  const row = (i, str) =>
    x
      ? `<row r="${i}"><c r="A${i}" t="inlineStr"><is><t>${str}</t></is></c><c r="B${i}"><v>${i}</v></c></row>`
      : `<table:table-row><table:table-cell office:value-type="string"><text:p>${str}</text:p></table:table-cell><table:table-cell office:value-type="float" office:value="${i}"/></table:table-row>`
  const rows = [row(1, 'Name'), row(2, 'Nick')]
  if (large) for (let i = 3; i <= extraRows + 2; i++) rows.push(row(i, randomBytes(155).toString('base64')))
  const base = archive(tableWriter(format).finish())
  const files = Object.fromEntries([...base.parts.keys()].map((name) => [name, base.xml(name)]))
  if (x) {
    const one = 'xl/worksheets/sheet1.xml'
    files['xl/workbook.xml'] = files['xl/workbook.xml']
      .replace('name="Table"', 'name="People"')
      .replace('</sheets>', '<sheet name="More" sheetId="2" r:id="rId2"/></sheets>')
    for (const [name, tag] of [
      ['xl/_rels/workbook.xml.rels', 'Relationship'],
      ['[Content_Types].xml', 'Override'],
    ]) {
      files[name] = files[name].replace(
        new RegExp('<' + tag + ' [^>]+sheet1.xml[^>]*/>'),
        (m) => m + m.replace('rId1', 'rId2').replace('sheet1', 'sheet2'),
      )
    }
    files['xl/worksheets/sheet2.xml'] = files[one].replace('</sheetData>', row(1, 'Second') + '</sheetData>')
    files[one] = files[one].replace('</sheetData>', rows.join('') + '</sheetData>')
  } else
    files['content.xml'] = files['content.xml']
      .replace('number-columns-repeated="1"', 'number-columns-repeated="2"')
      .replace('table:name="Table"', 'table:name="People"')
      .replace(
        '</table:table>',
        rows.join('') + '</table:table><table:table table:name="More">' + row(1, 'Second') + '</table:table>',
      )
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([k, v]) => [k, [strToU8(v), { level: k === 'mimetype' ? 0 : 1 }]]),
    ),
  )
}
