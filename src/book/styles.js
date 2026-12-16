import { palette } from './colors.js'
import { parse } from './core.js'
import SSF from 'ssf'
export function display(book, cell) {
  if (!cell) return ''
  if (cell.error) return cell.error
  if (cell.display && !cell.changed) return cell.display
  const fmt = book.styles[cell.style]?.format
  if (fmt && typeof cell.value === 'number') {
    try {
      return SSF.format(fmt, cell.value, { date1904: book.date1904 })
    } catch {}
  }
  return typeof cell.value === 'boolean' ? String(cell.value).toUpperCase() : String(cell.value ?? '')
}
export function excelStyles(zip) {
  const fonts = [],
    fills = [],
    borders = [],
    styles = [],
    formats = new Map(),
    diff = []
  let group, css, side, dxf
  const xml = zip.xml('xl/styles.xml', true)
  const color = palette(zip, xml)
  if (xml)
    parse(
      xml,
      (n, a) => {
        if (['fonts', 'fills', 'borders', 'cellXfs', 'dxfs'].includes(n)) group = n
        if (n === 'numFmt') formats.set(+a.numFmtId, a.formatCode)
        if (n === 'dxf') {
          dxf = {}
          diff.push(dxf)
        }
        if (['font', 'fill', 'border'].includes(n)) css = dxf || {}
        if (n === 'xf' && group === 'cellXfs') {
          css = { ...fonts[a.fontId], ...fills[a.fillId], ...borders[a.borderId] }
          styles.push({ css, format: formats.get(+a.numFmtId) ?? +a.numFmtId })
        }
        if (!css) return
        if (n === 'b' && a.val !== '0') css.fontWeight = 'bold'
        if (n === 'i' && a.val !== '0') css.fontStyle = 'italic'
        if (n === 'u') css.textDecoration = 'underline'
        if (n === 'sz') css.fontSize = Math.min(72, +a.val) + 'pt'
        if (n === 'name') css.fontFamily = a.val
        if (n === 'alignment') {
          if (['true', '1'].includes(a.wrapText)) css.whiteSpace = 'pre-wrap'
          if (['top', 'center', 'bottom'].includes(a.vertical))
            css.alignItems = { top: 'flex-start', center: 'center', bottom: 'flex-end' }[a.vertical]
        }
        if (n === 'alignment' && ['left', 'center', 'right'].includes(a.horizontal))
          css.textAlign = a.horizontal
        if (['left', 'right', 'top', 'bottom'].includes(n) && a.style) {
          side = 'border' + n[0].toUpperCase() + n.slice(1)
          css[side] = (a.style === 'thick' ? 3 : a.style === 'medium' ? 2 : 1) + 'px solid'
        }
        if (n === 'color' && color(a)) {
          if (side) css[side] += ' ' + color(a)
          else css.color = color(a)
        }
        if ((n === 'fgColor' || (dxf && n === 'bgColor')) && color(a)) css.backgroundColor = color(a)
      },
      (n) => {
        if (n === 'dxf') dxf = null
        if (n === group) group = null
        if (['left', 'right', 'top', 'bottom'].includes(n)) side = null
        if (!dxf && ['font', 'fill', 'border'].includes(n))
          ({ font: fonts, fill: fills, border: borders })[n].push(css)
      },
    )
  return { styles, diff }
}
function pixels(v) {
  const m = /^([\d.]+)(cm|mm|pt|in|px)$/.exec(v)
  if (m) return +m[1] * { cm: 96 / 2.54, mm: 96 / 25.4, pt: 96 / 72, in: 96, px: 1 }[m[2]]
}
export function odsStyles(zip, xml) {
  const styles = Object.create(null),
    formats = new Map()
  for (const part of [zip.xml('styles.xml', true), xml.split('<office:body>', 1)[0]]) {
    if (!part) continue
    let style, num
    const body = part.includes('<office:document-content')
      ? part.match(/<office:automatic-styles[\s\S]*?<\/office:automatic-styles>/)?.[0]
      : part
    if (!body || (!body.startsWith('<') && part.includes('<office:document-content'))) continue
    parse(
      body,
      (n, a) => {
        if (['number-style', 'percentage-style', 'date-style'].includes(n))
          num = { name: a['style:name'], type: n }
        if (num && n === 'number')
          formats.set(
            num.name,
            '0'.repeat(Math.min(100, +a['number:min-integer-digits'] || 1)) +
              (+a['number:decimal-places']
                ? '.' + '0'.repeat(Math.min(30, +a['number:decimal-places']))
                : '') +
              (num.type === 'percentage-style' ? '%' : ''),
          )
        if (n === 'date-style') formats.set(num.name, 'yyyy-mm-dd')
        if (n === 'style')
          style = styles[a['style:name']] = {
            css: {},
            parent: a['style:parent-style-name'],
            data: a['style:data-style-name'],
          }
        if (!style) return
        if (a['fo:wrap-option']) style.css.whiteSpace = a['fo:wrap-option'] === 'wrap' ? 'pre-wrap' : 'pre'
        if (a['style:vertical-align'])
          style.css.alignItems = { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[
            a['style:vertical-align']
          ]
        if (a['style:font-name']) style.css.fontFamily = a['style:font-name']
        if (n === 'map') {
          const match = /^cell-content\(\)\s*(>=|<=|!=|>|<|=)\s*(-?[\d.]+)$/.exec(a['style:condition'])
          if (match) (style.conditions ??= []).push([match[1], +match[2], a['style:apply-style-name']])
        }
        if (n === 'table-properties') style.hidden = a['table:display'] === 'false'
        if (n === 'table-column-properties') {
          style.properties = a
          style.width = pixels(a['style:column-width'])
        }
        if (n === 'table-row-properties') style.height = pixels(a['style:row-height'])
        for (const k of [
          'font-weight',
          'font-size',
          'font-style',
          'color',
          'background-color',
          'text-align',
          'border',
          'border-left',
          'border-right',
          'border-top',
          'border-bottom',
        ]) {
          const v = a['fo:' + k]
          if (v && /^[#\w. %+-]+$/.test(v)) style.css[k.replace(/-(.)/g, (_, c) => c.toUpperCase())] = v
        }
      },
      (n) => {
        if (n === 'style') style = null
        if (n.endsWith('-style')) num = null
      },
    )
  }
  function inherit(s, depth = 0) {
    if (!s || s.resolved || depth > 64) return
    s.resolved = true
    const parent = styles[s.parent]
    inherit(parent, depth + 1)
    s.css = { ...parent?.css, ...s.css }
    s.format = formats.get(s.data) ?? parent?.format
  }
  for (const s of Object.values(styles)) inherit(s)
  return styles
}
