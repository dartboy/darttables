import { letter, range } from './core.js'
import { xml, pack, paragraph } from './export.js'
import { toODF } from './formula.js'
import { display } from './styles.js'
function unsafe(reason) {
  throw Error(reason + ' Save a table snapshot with “Open as table” and download that instead.')
}
function replaceAttr(tag, name, value) {
  const re = new RegExp('\\s' + name + '\\s*=\\s*(?:"[^"]*"|\'[^\']*\')', 'g')
  return tag
    .replace(re, '')
    .replace(/\/?>$/, () => (value === undefined ? '' : ' ' + name + '="' + xml(value) + '"') + '>')
}
function excelCell(src, cell, id) {
  if (cell.error === '#CIRC!') unsafe('Resolve the circular reference at ' + id + ' before saving.')
  if (cell.special) unsafe('Cannot rewrite a shared or array formula at ' + id + '.')
  const old = cell.start !== undefined ? src.slice(cell.start, cell.end) : ''
  if (/<(?:r|extLst|phoneticPr)\b|\s(?:cm|vm)=/.test(old))
    unsafe('Rich content at ' + id + ' cannot be rewritten safely.')
  let tag = old ? src.slice(cell.start, cell.after) : '<c r="' + id + '">'
  if (!/^<c[\s/>]/.test(tag)) unsafe('Unexpected cell markup at ' + id + '.')
  const v = cell.value,
    f = cell.formula
  const t = cell.error
    ? 'e'
    : typeof v === 'number'
      ? 'n'
      : typeof v === 'boolean'
        ? 'b'
        : f
          ? 'str'
          : 'inlineStr'
  if (cell.plain) tag = replaceAttr(tag, 's')
  tag = replaceAttr(tag, 't', t)
  const formula = !f
    ? ''
    : (!cell.edited && old.match(/<f(?:\s[^>]*)?>[\s\S]*?<\/f>/)?.[0]) || '<f>' + xml(f.slice(1)) + '</f>'
  return (
    tag +
    formula +
    (t === 'inlineStr'
      ? '<is><t xml:space="preserve">' + xml(v) + '</t></is>'
      : '<v>' + xml(t === 'b' ? +v : v) + '</v>') +
    '</c>'
  )
}
function odsCell(book, src, cell, id) {
  const old = cell.start !== undefined ? src.slice(cell.start, cell.end) : ''
  if (
    cell.count > 1 ||
    cell.repeat > 1 ||
    cell.covered ||
    /<(?:office:annotation|draw:|text:(?:span|a\b|bookmark|note|field))/.test(old)
  )
    unsafe('Cannot safely replace repeated or rich content at ' + id + '.')
  let tag = old ? src.slice(cell.start, cell.after) : '<table:table-cell>'
  const v = cell.value
  const t = typeof v === 'number' ? 'float' : typeof v === 'boolean' ? 'boolean' : 'string'
  for (const attr of [
    'office:value',
    'office:string-value',
    'office:date-value',
    'office:time-value',
    'office:boolean-value',
    'calcext:value-type',
    'office:currency',
  ])
    tag = replaceAttr(tag, attr)
  if (cell.plain) tag = replaceAttr(tag, 'table:style-name')
  tag = replaceAttr(tag, 'office:value-type', t)
  if (t !== 'string') tag = replaceAttr(tag, t === 'float' ? 'office:value' : 'office:boolean-value', v)
  if (cell.edited) {
    if (cell.formula && cell.stale) unsafe('Cannot translate the new formula at ' + id + ' to OpenFormula.')
    tag = replaceAttr(tag, 'table:formula', cell.formula ? toODF(cell.formula) : undefined)
  }
  return tag + paragraph(display(book, cell)) + '</table:table-cell>'
}
function apply(src, patches) {
  patches.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[3] - b[3])
  const chunks = []
  let offset = 0
  for (const [start, end, text] of patches) {
    if (start < offset || start < 0 || end < start) unsafe('Overlapping worksheet edits.')
    chunks.push(src.slice(offset, start), text)
    offset = end
  }
  return chunks.join('') + src.slice(offset)
}
function patchSheet(book, s, src, changes, patches) {
  const ods = book.format === 'ods',
    missingRows = new Map(),
    inserted = new Map()
  const blankEdits = new Map()
  let extend = false
  for (const [r, c, cell] of changes.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const id = letter(c) + r,
      row = s.rows.get(r)
    if (ods && (!cell.start || cell.count > 1)) {
      const blank = row?.blanks?.find((b) => c >= b.col && c < b.col + b.count)
      if (blank) {
        if (blank.repeat > 1) unsafe('Cannot edit a repeated ODS row at ' + id + '.')
        if (!blankEdits.has(blank)) blankEdits.set(blank, [])
        blankEdits.get(blank).push([c, cell, id])
        continue
      }
    }
    const content = ods ? odsCell(book, src, cell, id) : excelCell(src, cell, id)
    if (cell.start !== undefined) {
      patches.push([cell.start, cell.end, content])
      continue
    }
    extend = true
    if (!row) {
      if (ods) unsafe('Cannot add new or repeated ODS rows at ' + id + '.')
      missingRows.set(r, (missingRows.get(r) || '') + content)
      continue
    }
    if (src.slice(row.after - 2, row.after) === '/>') unsafe('Cannot extend a collapsed row at ' + id + '.')
    if (ods) {
      const prev = inserted.get(r) ?? row.width
      if (row.repeat > 1 || c <= prev) unsafe('Cannot insert into a repeated ODS range at ' + id + '.')
      const gap = c - prev - 1
      inserted.set(r, c)
      const at = src.lastIndexOf('</table:table-row', row.end)
      patches.push([
        at,
        at,
        (gap ? '<table:table-cell table:number-columns-repeated="' + gap + '"/>' : '') + content,
        c,
      ])
    } else {
      const before = row.columns?.find(([col]) => col > c)
      const at = before?.[1] ?? src.lastIndexOf('</row', row.end)
      patches.push([at, at, content, c])
    }
  }
  for (const [blank, edits] of blankEdits) {
    const tag = src.slice(blank.start, blank.after)
    const empty = (n) =>
      !n ? '' : replaceAttr(tag, 'table:number-columns-repeated', n > 1 ? n : undefined).slice(0, -1) + '/>'
    if (!tag.endsWith('/>') && src.slice(blank.after, blank.end).trim() !== '</table:table-cell>')
      unsafe('A blank cell contains embedded content.')
    let text = '',
      pos = blank.col
    for (const [c, cell, id] of edits) {
      const content = odsCell(book, src, { ...blank, ...cell, count: 1 }, id)
      text += empty(c - pos) + content.replace(/\stable:number-columns-repeated=(?:"[^"]*"|'[^']*')/, '')
      pos = c + 1
    }
    patches.push([blank.start, blank.end, text + empty(blank.col + blank.count - pos)])
  }
  if (!ods && extend) {
    const dimension = /<dimension\b[^>]*\bref="([^"]+)"[^>]*\/>/.exec(src)
    if (dimension) {
      const [, , y, x] = range(dimension[1])
      patches.push([
        dimension.index,
        dimension.index + dimension[0].length,
        '<dimension ref="A1:' + letter(Math.max(x, s.layout.end[1])) + Math.max(y, s.layout.end[0]) + '"/>',
      ])
    }
    for (const [r, text] of missingRows) {
      const at = [...s.rows].find(([n]) => n > r)?.[1].start ?? src.indexOf('</sheetData>')
      patches.push([at, at, '<row r="' + r + '">' + text + '</row>', r])
    }
  }
}
export function saveCopy(book, acknowledged = false) {
  const { zip } = book,
    parts = new Map()
  let stale = false
  for (const [i, s] of book.sheets.entries()) {
    book.ensure(i)
    const changes = []
    for (const [pos, original] of s.cells) {
      if (!original.edited && !original.formula) continue
      const r = Math.floor((pos - 1) / 16384) + 1,
        c = ((pos - 1) % 16384) + 1
      const cell = book.calculate(i, r, c)
      if (cell.stale) stale = true
      if (cell.edited || (cell.changed && !cell.stale)) changes.push([r, c, cell])
    }
    if (changes.length || s.widths?.size) {
      if (!parts.has(s.path)) parts.set(s.path, { src: zip.xml(s.path), patches: [] })
      const { src, patches } = parts.get(s.path)
      if (s.widths?.size) patchWidths(book, s, src, patches, i)
      patchSheet(book, s, src, changes, patches)
    }
  }
  if (stale && !acknowledged) return { stale: true }
  const files = Object.create(null)
  for (const name of zip.parts.keys()) {
    if (parts.size && /signature/i.test(name)) unsafe('Changes would invalidate a document signature.')
    if (!parts.has(name)) {
      files[name] = zip.read(name)
      continue
    }
    const { src, patches } = parts.get(name)
    let result = apply(src, patches)
    if (book.format === 'ods' && !result.includes('xmlns:of='))
      result = result.replace(
        '<office:document-content',
        '<office:document-content xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2"',
      )
    files[name] = result
  }
  return { bytes: pack(files) }
}
// Split column runs only at edited columns, preserving unrelated attributes.
function patchWidths(book, s, src, patches, i) {
  const ods = book.format === 'ods'
  const widths = new Map([...s.widths].sort(([a], [b]) => a - b))
  const styles = []
  const prefix = 'dt' + i + '_' + crypto.randomUUID().replaceAll('-', '') + '_'
  function run(tag, a, b, width, original) {
    if (b < a) return ''
    if (!tag.endsWith('/>')) unsafe('Cannot safely split a column with child markup.')
    const attr = (k, v) => {
      tag = replaceAttr(tag, k, v).slice(0, -1) + '/>'
    }
    if (ods) {
      attr('table:number-columns-repeated', a === b ? undefined : b - a + 1)
      if (width) {
        const name = prefix + a
        const props = original && book.styles[original]?.properties
        const properties = Object.entries({
          ...props,
          'style:column-width': (width / 96).toFixed(6) + 'in',
          'style:use-optimal-column-width': 'false',
        })
          .map(([k, v]) => k + '="' + xml(v) + '"')
          .join(' ')
        styles.push(
          '<style:style style:name="' +
            name +
            '" style:family="table-column"><style:table-column-properties ' +
            properties +
            '/></style:style>',
        )
        attr('table:style-name', name)
      }
    } else {
      attr('min', a)
      attr('max', b)
      if (width) {
        attr('width', ((width - 5) / 7).toFixed(6))
        attr('customWidth', 1)
        attr('bestFit', undefined)
      }
    }
    return tag
  }
  let last = 0,
    at
  for (const { a, b, start: from, after, end, style } of s.columnRuns || []) {
    let tag = src.slice(from, after)
    if (after !== end) {
      if (!/^<\/[^>]+>$/.test(src.slice(after, end).trim()))
        unsafe('Cannot split a column containing other content.')
      tag = tag.slice(0, -1) + '/>'
    }
    if (!a || !b || a <= last) unsafe('Unexpected column layout.')
    let text = '',
      start = a
    for (const [c, w] of widths) {
      if (c > b) break
      if (c < a) text += run('<col/>', c, c, w)
      else {
        text += run(tag, start, c - 1) + run(tag, c, c, w, style)
        start = c + 1
      }
      widths.delete(c)
    }
    at = end
    if (text) patches.push([from, at, text + run(tag, start, b)])
    last = b
  }
  if (widths.size) {
    let text = ''
    for (const [c, w] of widths) {
      if (ods) text += run('<table:table-column/>', last + 1, c - 1)
      text += run(ods ? '<table:table-column/>' : '<col/>', c, c, w)
      last = c
    }
    if (!at) {
      at = s.dataStart
      if (!at || (ods && at === s.stop)) unsafe('Cannot insert columns in this sheet.')
      if (!ods) text = '<cols>' + text + '</cols>'
    }
    patches.push([at, at, text])
  }
  if (ods) {
    const start = src.indexOf('<office:document-content'),
      end = src.indexOf('>', start)
    if (!patches.some((p) => p[0] === end) && !src.slice(start, end).includes('xmlns:style='))
      patches.push([end, end, ' xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"'])
    const pos = src.indexOf('</office:automatic-styles>')
    if (pos >= 0) patches.push([pos, pos, styles.join('')])
    else {
      const empty = /<office:automatic-styles\s*\/>/.exec(src)
      const insert = empty?.index ?? src.indexOf('<office:body')
      const existing = patches.find((p) => p[0] === insert && p[2].startsWith('<office:automatic-styles>'))
      if (existing)
        existing[2] = existing[2].replace(
          '</office:automatic-styles>',
          styles.join('') + '</office:automatic-styles>',
        )
      else
        patches.push([
          insert,
          insert + (empty?.[0].length || 0),
          '<office:automatic-styles>' + styles.join('') + '</office:automatic-styles>',
        ])
    }
  }
}
