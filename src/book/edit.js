import { key, limit } from './core.js'
export function inputValue(cell) {
  return (
    cell?.formula ??
    (typeof cell?.value === 'boolean' ? String(cell.value).toUpperCase() : String(cell?.value ?? ''))
  )
}
function changed(original, input, plain) {
  const cell = {
    ...original,
    value: input,
    changed: true,
    edited: true,
    type: 'str',
    formula: undefined,
    display: undefined,
  }
  if (plain) {
    cell.style = undefined
    cell.plain = true
  }
  if (input.startsWith('=')) {
    cell.formula = input
    cell.value = ''
  } else if (input.startsWith("'")) cell.value = input.slice(1)
  else if (/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(input) && isFinite(+input)) {
    cell.value = +input
    cell.type = 'n'
  } else if (/^(true|false)$/i.test(input)) {
    cell.value = input.toLowerCase() === 'true'
    cell.type = 'b'
  }
  return cell
}
export function editor(book) {
  const originals = new Map()
  let previous = new Map()
  return function apply(history = [], cursor = history.length) {
    const current = new Map(),
      widths = book.sheets.map(() => new Map())
    for (const batch of history.slice(0, cursor))
      for (const e of batch) {
        const { i, r, c, input } = e
        if (e.width !== undefined) {
          limit(c, 16384)
          if (!Number.isFinite(e.width) || e.width < 36 || e.width > 1000) throw Error('Invalid column width')
          book.ensure(i)
          widths[i].set(c, e.width)
          continue
        }
        limit(r)
        limit(c, 16384)
        if (typeof input !== 'string' || input.length > 32767) throw Error('Cell exceeds 32,767 characters')
        const s = book.ensure(i, r),
          id = i + ':' + key(r, c)
        if (!originals.has(id)) originals.set(id, s.cells.get(key(r, c)))
        if (
          originals.get(id)?.covered ||
          s.layout.merges.some(([a, b, y, x]) => r >= a && r <= y && c >= b && c <= x && (r !== a || c !== b))
        )
          throw Error('Edit the upper-left cell of a merged range.')
        current.set(id, current.get(id)?.plain ? { ...e, plain: true } : e)
      }
    const dirty = []
    for (const [id, { i, r, c }] of new Map([...previous, ...current])) {
      const input = current.get(id)?.input
      if (input === previous.get(id)?.input && current.get(id)?.plain === previous.get(id)?.plain) continue
      dirty.push(id)
      const s = book.sheets[i],
        old = originals.get(id)
      if (input === undefined && !old) s.cells.delete(key(r, c))
      else s.cells.set(key(r, c), input === undefined ? old : changed(old, input, current.get(id).plain))
      if (input !== undefined) {
        s.layout.end[0] = Math.max(s.layout.end[0], r)
        s.layout.end[1] = Math.max(s.layout.end[1], c)
      }
    }
    for (const [i, s] of book.sheets.entries()) {
      if (dirty.length) s.index = null
      if (!widths[i].size && !s.widths?.size) continue
      s.baseWidths ??= s.layout.w
      s.widths = widths[i]
      s.layout.w = [...s.baseWidths, ...Array.from(s.widths, ([c, w]) => [c, c, w])]
    }
    book.invalidate(dirty)
    previous = current
  }
}
