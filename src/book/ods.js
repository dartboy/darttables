import { fromODF } from './formula.js'
import { odsStyles } from './styles.js'
import { parse, scanner, sheet, limit, put } from './core.js'
export function odf(zip) {
  if (zip.xml('META-INF/manifest.xml', true).includes('encryption-data'))
    throw Error('Password-protected documents are unsupported')
  const xml = zip.xml('content.xml'),
    sheets = [],
    styles = odsStyles(zip, xml)
  if (/<!DOCTYPE/i.test(xml)) throw Error('Document types are unsupported')
  const tags = /<table:table(?=[\s/>])[^>]*>|<\/table:table\s*>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g
  let current
  for (const m of xml.matchAll(tags)) {
    if (m[0].startsWith('<!')) continue
    if (m[0].startsWith('</')) {
      if (!current) throw Error('Malformed ODS table')
      current.stop = m.index + m[0].length
      current = null
    } else {
      if (current) throw Error('Nested sheets are unsupported')
      parse(m[0].replace(/\/?>$/, '/>'), (n, a) => {
        current = sheet(
          a['table:name'],
          'content.xml',
          a['table:display'] === 'false' || !!styles[a['table:style-name']]?.hidden,
        )
        current.start = m.index
        current.dataStart = m.index + m[0].length
        sheets.push(current)
        limit(sheets.length, 1024)
      })
      if (m[0].endsWith('/>')) {
        current.stop = m.index + m[0].length
        current = null
      }
    }
  }
  if (current) throw Error('Incomplete ODS table')
  panes(zip, sheets)
  function load(s) {
    let row = 1,
      col = 1,
      columns = 1,
      repeat,
      cell,
      count,
      paragraph = false,
      txt,
      attrs
    const l = s.layout,
      defaults = []
    let rowDefault
    const scan = scanner(
      xml.slice(s.start, s.stop),
      (n, a, start, after) => {
        start += s.start
        after += s.start
        const style = a['table:style-name']
        if (n === 'table-column') {
          const k = limit(+(a['table:number-columns-repeated'] || 1), 16384)
          ;(s.columnRuns ??= []).push({ start, after, a: columns, b: columns + k - 1, style })
          l.w.push([
            columns,
            columns + k - 1,
            a['table:visibility'] === 'collapse' ? 0 : styles[style]?.width || 100,
          ])
          if (a['table:default-cell-style-name'])
            for (let c = columns; c < columns + k; c++) defaults[c] = a['table:default-cell-style-name']
          columns += k
        }
        if (n === 'table-row') {
          rowDefault = a['table:default-cell-style-name']
          repeat = limit(+(a['table:number-rows-repeated'] || 1))
          col = 1
          s.rows.set(row, { start, after, repeat })
          if (styles[style]?.height || a['table:visibility'] === 'collapse')
            l.h.push([row, row + repeat - 1, a['table:visibility'] === 'collapse' ? 0 : styles[style].height])
        }
        if (n === 'table-cell' || n === 'covered-table-cell') {
          count = limit(+(a['table:number-columns-repeated'] || 1), 16384)
          attrs = a
          txt = ''
          cell = { start, after, style, count, repeat, covered: n === 'covered-table-cell' }
          if (a['table:formula']) cell.formula = fromODF(a['table:formula'])
          if (a['table:number-columns-spanned'] || a['table:number-rows-spanned'])
            l.merges.push([
              row,
              col,
              limit(row + +(a['table:number-rows-spanned'] || 1) - 1),
              limit(col + +(a['table:number-columns-spanned'] || 1) - 1, 16384),
            ])
        }
        if (cell && n === 'p') {
          if (txt) txt += '\n'
          paragraph = true
        }
        if (paragraph && n === 's') txt += ' '.repeat(limit(+(a['text:c'] || 1), 32767))
        if (paragraph && n === 'line-break') txt += '\n'
        if (paragraph && n === 'tab') txt += '\t'
      },
      (n, end) => {
        end += s.start
        if (n === 'table-column') s.columnRuns.at(-1).end = end
        if (n === 'p') paragraph = false
        if (n === 'table-row') {
          s.rows.get(row).width = col - 1
          s.rows.get(row).end = end
          row += repeat
        }
        if (n === 'table-cell' || n === 'covered-table-cell') {
          cell.end = end
          cell.type = attrs['office:value-type']
          cell.value =
            attrs['office:value'] !== undefined
              ? +attrs['office:value']
              : cell.type === 'boolean'
                ? attrs['office:boolean-value'] === 'true'
                : (attrs['office:date-value'] ?? attrs['office:string-value'] ?? txt)
          if (cell.type === 'date' && attrs['office:date-value']) {
            const ms = Date.parse(attrs['office:date-value'])
            if (Number.isFinite(ms)) cell.value = ms / 86400000 + 25569
          }
          cell.display = txt || attrs['office:date-value']
          if (!cell.type && !cell.formula && !txt && !cell.covered) {
            const info = s.rows.get(row)
            ;(info.blanks ??= []).push({ col, ...cell })
          }
          if (cell.type || cell.formula || txt || ((cell.style || cell.covered) && count * repeat <= 1000)) {
            limit(count * repeat, 1500000)
            for (let i = 0; i < repeat; i++)
              for (let j = 0; j < count; j++)
                put(
                  s,
                  row + i,
                  col + j,
                  cell.style || !(rowDefault || defaults[col + j])
                    ? cell
                    : { ...cell, style: rowDefault || defaults[col + j] },
                )
          }
          col += count
          cell = null
        }
      },
      (t) => {
        if (paragraph) txt += t
      },
    )
    return (to) => scan(() => row > to)
  }
  return { sheets, load, styles }
}

function panes(zip, sheets) {
  const settings = zip.xml('settings.xml', true)
  if (!settings) return
  let item, value, view
  parse(
    settings,
    (n, a) => {
      if (n === 'config-item-map-entry') view = sheets.find((s) => s.name === a['config:name'])
      if (n === 'config-item') {
        item = a['config:name']
        value = ''
      }
    },
    (n) => {
      if (n === 'config-item' && view) {
        if (item === 'VerticalSplitMode') view.freezeRows = +value === 2
        if (item === 'HorizontalSplitMode') view.freezeCols = +value === 2
        if (item === 'VerticalSplitPosition') view.layout.freeze[0] = +value
        if (item === 'HorizontalSplitPosition') view.layout.freeze[1] = +value
      }
      if (n === 'config-item-map-entry') view = null
    },
    (t) => {
      value = t
    },
  )
  for (const s of sheets) {
    if (!s.freezeRows) s.layout.freeze[0] = 0
    if (!s.freezeCols) s.layout.freeze[1] = 0
  }
}
