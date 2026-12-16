import { strToU8, zipSync } from 'fflate'
import { letter, limit } from './core.js'
export function xml(value) {
  const s = String(value ?? '')
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s) || s.length > 32767)
    throw Error('Unsupported control character or cell longer than 32,767 characters')
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\r', '&#13;')
}
export const paragraph = (value) =>
  '<text:p>' +
  xml(value).replace(/ +|\t|\n/g, (m) =>
    m === '\t' ? '<text:tab/>' : m === '\n' ? '<text:line-break/>' : '<text:s text:c="' + m.length + '"/>',
  ) +
  '</text:p>'
export function pack(files) {
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([k, v]) => [
        k,
        [typeof v === 'string' ? strToU8(v) : v, { level: k === 'mimetype' ? 0 : 4 }],
      ]),
    ),
  )
}
const ns = 'http://schemas.openxmlformats.org/'
const rel = ns + 'officeDocument/2006/relationships'
const sheet = ns + 'spreadsheetml/2006/main'
const types = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
const relationships = (type, target) =>
  `<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`
const mime = 'application/vnd.oasis.opendocument.spreadsheet'
const od = 'urn:oasis:names:tc:opendocument:xmlns:'
export function tableWriter(format) {
  const x = format === 'xlsx',
    lines = []
  let length = 0,
    cells = 0,
    columns = 1
  function append(rows) {
    for (const row of rows) {
      const r = limit(lines.length + 1)
      columns = Math.max(columns, row.length)
      if ((cells += row.length) > 1500000)
        throw Error('Spreadsheet download exceeds 1.5 million cells. Filter rows or download CSV.')
      const data = row
        .map((v, j) =>
          x
            ? `<c r="${letter(j + 1)}${r}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`
            : `<table:table-cell office:value-type="string">${paragraph(v)}</table:table-cell>`,
        )
        .join('')
      if ((length += data.length) > 100e6)
        throw Error('Spreadsheet download too large. Filter rows or download CSV.')
      lines.push(x ? `<row r="${r}">${data}</row>` : `<table:table-row>${data}</table:table-row>`)
    }
  }
  function finish() {
    const rows = lines.join('')
    return pack(
      x
        ? {
            '[Content_Types].xml': `<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${types}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${types}worksheet+xml"/></Types>`,
            '_rels/.rels': relationships('officeDocument', 'xl/workbook.xml'),
            'xl/workbook.xml': `<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets><sheet name="Table" sheetId="1" r:id="rId1"/></sheets></workbook>`,
            'xl/_rels/workbook.xml.rels': relationships('worksheet', 'worksheets/sheet1.xml'),
            'xl/worksheets/sheet1.xml': `<worksheet xmlns="${sheet}"><sheetData>${rows}</sheetData></worksheet>`,
          }
        : {
            mimetype: mime,
            'META-INF/manifest.xml': `<manifest:manifest xmlns:manifest="${od}manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="${mime}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`,
            'content.xml': `<office:document-content xmlns:office="${od}office:1.0" xmlns:table="${od}table:1.0" xmlns:text="${od}text:1.0" xmlns:of="${od}of:1.2" office:version="1.2"><office:body><office:spreadsheet><table:table table:name="Table"><table:table-column table:number-columns-repeated="${columns}"/>${rows}</table:table></office:spreadsheet></office:body></office:document-content>`,
          },
    )
  }
  return { append, finish }
}

// ODS conversion writes a new package. Native saves always patch the original.
export function convertedWorkbook(book) {
  const files = {},
    sheets = [],
    links = [],
    overrides = []
  const styles = [{}],
    ids = new Map()
  const tag = (name, attrs) => '<' + name + ' ' + attrs + '/>'
  const color = (v) => (/^#[a-f0-9]{6}$/i.test(v) ? 'rgb="FF' + v.slice(1) + '"' : '')
  function cellXml(i, r, c) {
    const cell = book.calculate(i, r, c)
    const style = cell.style
    if (style && !ids.has(style)) {
      ids.set(style, styles.length)
      styles.push(book.styles[style] || {})
    }
    const v = cell.value
    const f = cell.formula?.startsWith('=') ? '<f>' + xml(cell.formula.slice(1)) + '</f>' : ''
    const t = cell.error
      ? 'e'
      : typeof v === 'number'
        ? 'n'
        : typeof v === 'boolean'
          ? 'b'
          : f
            ? 'str'
            : 'inlineStr'
    const value =
      t === 'inlineStr'
        ? '<is><t xml:space="preserve">' + xml(v) + '</t></is>'
        : '<v>' + xml(t === 'b' ? +v : v) + '</v>'
    return (
      '<c r="' + letter(c) + r + '" s="' + (ids.get(style) || 0) + '" t="' + t + '">' + f + value + '</c>'
    )
  }
  const part = (id, type, target, kind) => {
    links.push(tag('Relationship', `Id="rId${id}" Type="${rel}/${type}" Target="${target}"`))
    overrides.push(tag('Override', `PartName="/xl/${target}" ContentType="${types}${kind}+xml"`))
  }
  for (const [i, s] of book.sheets.entries()) {
    book.ensure(i)
    if (!s.name || s.name.length > 31 || /[\\/:*?\[\]]/.test(s.name))
      throw Error('A worksheet name is incompatible with XLSX. Save an ODS copy.')
    const id = i + 1,
      path = 'worksheets/sheet' + id + '.xml'
    part(id, 'worksheet', path, 'worksheet')
    sheets.push(
      tag(
        'sheet',
        `name="${xml(s.name)}" sheetId="${id}" r:id="rId${id}" state="${s.hidden ? 'hidden' : 'visible'}"`,
      ),
    )
    const { w, h, merges } = s.layout,
      widths = [],
      heights = new Map(),
      rows = new Map()
    for (const [a, b, width] of w) for (let c = a; c <= b; c++) widths[c] = width
    const cols = widths
      .map((width, c) =>
        tag(
          'col',
          `min="${c}" max="${c}" width="${Math.max(0, (width - 5) / 7)}" customWidth="1" hidden="${+!width}"`,
        ),
      )
      .join('')
    for (const [a, b, height] of h)
      for (let r = a; r <= Math.min(b, s.layout.end[0]); r++) {
        heights.set(r, height)
        rows.set(r, [])
      }
    for (const pos of s.cells.keys()) {
      const r = Math.floor((pos - 1) / 16384) + 1
      if (!rows.has(r)) rows.set(r, [])
      rows.get(r).push(((pos - 1) % 16384) + 1)
    }
    const data = [...rows]
      .sort(([a], [b]) => a - b)
      .map(([r, columns]) => {
        const ht = heights.get(r)
        return (
          '<row r="' +
          r +
          '"' +
          (ht == null ? '' : ` ht="${ht * 0.75}" customHeight="1" hidden="${+!ht}"`) +
          '>' +
          columns
            .sort((a, b) => a - b)
            .map((c) => cellXml(i, r, c))
            .join('') +
          '</row>'
        )
      })
      .join('')
    const ranges = merges
      .map(([a, b, y, x]) => tag('mergeCell', 'ref="' + letter(b) + a + ':' + letter(x) + y + '"'))
      .join('')
    files['xl/' + path] =
      `<worksheet xmlns="${sheet}">${cols ? '<cols>' + cols + '</cols>' : ''}<sheetData>${data}</sheetData>${ranges ? '<mergeCells count="' + merges.length + '">' + ranges + '</mergeCells>' : ''}</worksheet>`
  }
  part(sheets.length + 1, 'styles', 'styles.xml', 'styles')
  const fonts = [],
    fills = [
      '<fill><patternFill patternType="none"/></fill>',
      '<fill><patternFill patternType="gray125"/></fill>',
    ],
    formats = [],
    xfs = [],
    borders = []
  for (const [i, { css = {}, format }] of styles.entries()) {
    const { fontSize, fontWeight, fontStyle, fontFamily, textAlign, alignItems } = css
    fonts.push(
      '<font>' +
        (fontWeight === 'bold' ? '<b/>' : '') +
        (fontStyle === 'italic' ? '<i/>' : '') +
        tag('sz', 'val="' + (parseFloat(fontSize) || 11) + '"') +
        (color(css.color) ? tag('color', color(css.color)) : '') +
        tag('name', 'val="' + xml(fontFamily || 'Calibri') + '"') +
        '</font>',
    )
    const bg = color(css.backgroundColor)
    if (bg)
      fills.push('<fill><patternFill patternType="solid">' + tag('fgColor', bg) + '</patternFill></fill>')
    if (format) formats.push(tag('numFmt', `numFmtId="${164 + i}" formatCode="${xml(format)}"`))
    borders.push(
      '<border>' +
        ['Left', 'Right', 'Top', 'Bottom']
          .map((side) => {
            const v = css['border' + side] || css.border
            const n = side.toLowerCase(),
              attr = color(v?.match(/#[\da-f]{6}/i)?.[0])
            return v && v !== 'none'
              ? '<' + n + ' style="thin">' + (attr ? tag('color', attr) : '') + '</' + n + '>'
              : '<' + n + '/>'
          })
          .join('') +
        '</border>',
    )
    const horizontal =
      { start: 'left', end: 'right', left: 'left', right: 'right', center: 'center' }[textAlign] || 'general'
    const vertical = { 'flex-start': 'top', center: 'center' }[alignItems] || 'bottom'
    xfs.push(
      `<xf numFmtId="${format ? 164 + i : 0}" fontId="${i}" fillId="${bg ? fills.length - 1 : 0}" borderId="${i}" xfId="0" applyAlignment="1" applyNumberFormat="1" applyFill="1" applyFont="1" applyBorder="1"><alignment horizontal="${horizontal}" vertical="${vertical}" wrapText="${+(css.whiteSpace === 'pre-wrap')}"/></xf>`,
    )
  }
  const group = (n, items) => (items.length ? `<${n} count="${items.length}">${items.join('')}</${n}>` : '')
  files['xl/styles.xml'] =
    `<styleSheet xmlns="${sheet}">${group('numFmts', formats) + group('fonts', fonts) + group('fills', fills) + group('borders', borders)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${group('cellXfs', xfs)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  files['xl/workbook.xml'] =
    `<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets>${sheets.join('')}</sheets></workbook>`
  files['_rels/.rels'] = relationships('officeDocument', 'xl/workbook.xml')
  files['xl/_rels/workbook.xml.rels'] =
    `<Relationships xmlns="${ns}package/2006/relationships">${links.join('')}</Relationships>`
  files['[Content_Types].xml'] =
    `<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${types}sheet.main+xml"/>${overrides.join('')}</Types>`
  return pack(files)
}
