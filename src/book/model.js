import { appearance } from './conditions.js'
import { calculations } from './formula.js'
import { display } from './styles.js'
import { archive, key } from './core.js'
import { excel } from './xlsx.js'
import { odf } from './ods.js'
export function openBook(bytes, format) {
  const zip = archive(bytes)
  const book = format === 'ods' ? odf(zip) : excel(zip)
  const first = book.sheets.findIndex((s) => !s.hidden)
  if (first < 0) throw Error('No visible worksheets')
  function ensure(i, to = Infinity) {
    const s = book.sheets[i]
    if (!s) throw Error('Unknown worksheet')
    if (s.failure) throw s.failure
    if (!s.done) {
      try {
        s.scan ??= book.load(s)
        s.done = s.scan(to)
        if (s.done) s.scan = null
      } catch (e) {
        s.failure = e
        throw e
      }
    }
    return s
  }
  function viewport(i, rows, cols, cached = false) {
    // A failed XLSX scan must still serve the already decoded preview.
    const s = cached && format === 'xlsx' ? book.sheets[i] : ensure(i, Math.max(...rows)),
      cells = []
    for (const r of rows)
      for (const c of cols) {
        const cell = cached ? s.cells.get(key(r, c)) : book.calculate(i, r, c)
        if (cell)
          cells.push({
            r,
            c,
            value: cell.value,
            formula: cell.formula,
            stale: cell.stale,
            css: appearance(book, s, cell, r, c),
            text: display(book, cell),
          })
      }
    return { cells, layout: s.layout, done: s.done }
  }
  Object.assign(book, { format, zip, first, ensure, viewport })
  return Object.assign(book, calculations(book))
}
