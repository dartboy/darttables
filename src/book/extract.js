import { range } from './core.js'
import { display } from './styles.js'
export function extract(book, { i, area, header, raw, preview }) {
  const [r, c, y, x] = range(area)
  if (x - c >= 1900 || (x - c + 1) * (y - r + 1) > 1500000)
    throw Error('Choose up to 1,900 columns and 1.5 million cells.')
  if (!Number.isInteger(header) || header < r || header > y)
    throw Error('Choose a header row inside the range.')
  const end = preview ? Math.min(y, header + 5) : y
  book.ensure(i, end)
  const rows = []
  let stale = false,
    chars = 0
  for (let a = header; a <= end; a++) {
    const row = []
    for (let b = c; b <= (preview ? Math.min(x, c + 9) : x); b++) {
      const cell = book.calculate(i, a, b)
      if (cell?.stale) stale = true
      const v = raw ? String(cell?.value ?? '') : display(book, cell)
      if ((chars += v.length) > 64000000) throw Error('Choose a smaller range.')
      row.push(v)
    }
    rows.push(row)
  }
  return { rows, stale }
}
