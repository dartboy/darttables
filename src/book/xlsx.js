import { excelStyles } from './styles.js'
import { parse, scanner, sheet, address, range, limit, put } from './core.js'
const yes = (v) => v === '1' || v === 'true'
export function excel(zip) {
  const links = new Map(),
    sheets = []
  parse(zip.xml('xl/_rels/workbook.xml.rels'), (n, a) => {
    if (n === 'Relationship' && a.TargetMode !== 'External' && a.Type?.endsWith('/worksheet'))
      links.set(a.Id, a.Target.startsWith('/') ? a.Target.slice(1) : 'xl/' + a.Target)
  })
  let date1904 = false
  parse(zip.xml('xl/workbook.xml'), (n, a) => {
    if (n === 'workbookPr') date1904 = yes(a.date1904)
    if (n === 'sheet') {
      const id = a['r:id'] ?? Object.entries(a).find(([key]) => key.endsWith(':id'))?.[1]
      if (links.has(id)) sheets.push(sheet(a.name, links.get(id), ['hidden', 'veryHidden'].includes(a.state)))
    }
  })
  const strings = []
  let value = '',
    reading = false
  const more = scanner(
    zip.xml('xl/sharedStrings.xml', true),
    (n) => {
      if (n === 'si') value = ''
      if (n === 't') reading = true
    },
    (n) => {
      if (n === 't') reading = false
      if (n === 'si') {
        limit(strings.length + 1, 1500000)
        strings.push(value)
      }
    },
    (t) => {
      if (reading) value += t
    },
  )
  function load(s) {
    const xml = zip.xml(s.path),
      l = s.layout
    let row = 0,
      col = 0,
      cell,
      field,
      raw,
      formula,
      areas,
      rule,
      condition
    const scan = scanner(
      xml,
      (n, a, start, after) => {
        if (n === 'conditionalFormatting' && a.sqref) areas = a.sqref.trim().split(/\s+/).map(range)
        if (n === 'cfRule' && areas && a.type === 'cellIs')
          rule = { areas, op: a.operator, style: a.dxfId, values: [] }
        if (n === 'formula' && rule) condition = ''
        if (n === 'sheetFormatPr') {
          l.height = (+a.defaultRowHeight * 4) / 3 || 24
          l.width = +a.defaultColWidth * 7 || 100
        }
        if (n === 'pane' && a.state?.startsWith('frozen')) l.freeze = [+a.ySplit || 0, +a.xSplit || 0]
        if (n === 'sheetData') s.dataStart = start
        if (n === 'col') {
          ;(s.columnRuns ??= []).push({ start, after, a: +a.min, b: +a.max })
          l.w.push([
            limit(+a.min, 16384),
            limit(+a.max, 16384),
            yes(a.hidden) ? 0 : +a.width * 7 + 5 || l.width,
          ])
        }
        if (n === 'mergeCell') {
          const area = range(a.ref)
          l.merges.push(area)
          l.end[0] = Math.max(l.end[0], area[2])
          l.end[1] = Math.max(l.end[1], area[3])
        }
        if (n === 'row') {
          row = limit(a.r ? +a.r : row + 1)
          col = 0
          s.rows.set(row, { start, after })
          if (a.ht || yes(a.hidden)) l.h.push([row, row, yes(a.hidden) ? 0 : (+a.ht * 4) / 3])
        }
        if (n === 'c') {
          col = a.r ? address(a.r)[1] : col + 1
          const info = s.rows.get(row)
          if (!info) throw Error('Cell outside a worksheet row')
          ;(info.columns ??= []).push([col, start])
          cell = { start, after, type: a.t, style: +a.s || 0 }
          raw = ''
          formula = ''
        }
        if (cell && ['v', 'f', 't'].includes(n)) {
          field = n
          if (n === 'f') cell.special = a.t && a.t !== 'normal' ? a.t : undefined
        }
      },
      (n, end) => {
        if (n === 'col') s.columnRuns.at(-1).end = end
        if (n === 'formula' && rule) {
          rule.values.push(condition)
          condition = undefined
        }
        if (n === 'cfRule' && rule) {
          s.rules.push(rule)
          rule = null
        }
        if (n === 'conditionalFormatting') areas = null
        if (n === field) field = null
        if (n === 'row') s.rows.get(row).end = end
        if (n === 'c' && cell) {
          const t = cell.type
          if (t === 's') {
            more(() => strings.length > +raw)
            if (strings[+raw] === undefined) throw Error('Missing shared string')
          }
          cell.value =
            t === 's'
              ? strings[+raw]
              : t === 'b'
                ? yes(raw)
                : (!t || t === 'n') && raw !== ''
                  ? Number(raw)
                  : raw
          if (formula || cell.special) cell.formula = '=' + formula
          cell.end = end
          put(s, row, col, cell)
          cell = null
        }
      },
      (t) => {
        if (condition !== undefined) condition += t
        if (field === 'f') formula += t
        else if (field) raw += t
      },
    )
    return (to) => scan(() => row > to)
  }
  return { sheets, load, date1904, ...excelStyles(zip) }
}
