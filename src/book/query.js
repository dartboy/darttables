import { decimalNumber, transformNumber } from '../numbers.js'
import { physical } from '../columns.js'
import { projectedWidth } from './axis.js'
import { indices, size, summary } from '../selection.js'
import { inputValue } from './edit.js'
import Papa from 'papaparse'
import { sortKey, compareKeys, matches, searchTest, hasFilters } from '../filters.js'
import { key, letter } from './core.js'
import { appearance } from './conditions.js'
import { display } from './styles.js'

// Index occupied cells only. A sparse worksheet may be a million rows tall.
function indexSheet(book, i) {
  const s = book.ensure(i)
  if (s.index) return s.index
  const columns = new Map(),
    candidates = [],
    hidden = new Set()
  for (const [a, b, h] of s.layout.h) if (!h) for (let r = a; r <= b; r++) hidden.add(r)
  for (const [id, cell] of s.cells) {
    if (!cell.formula && (cell.value === '' || cell.value == null)) continue
    const r = Math.floor((id - 1) / 16384) + 1
    if (!columns.has(r)) columns.set(r, [])
    columns.get(r).push((id - 1) % 16384)
  }
  const rows = [...columns.keys()].sort((a, b) => a - b)
  const merged = new Set(s.layout.merges.map(([r]) => r))
  for (const [j, r] of rows.entries()) {
    const cols = columns.get(r)
    if (
      cols.length !== 1 ||
      cols[0] !== 0 ||
      merged.has(r) ||
      columns.get(rows[j + 1])?.length < 2 ||
      j === rows.length - 1
    )
      continue
    const cell = s.cells.get(key(r, 1)),
      css = book.styles[cell.style]?.css
    if (
      !cell.formula &&
      typeof cell.value === 'string' &&
      (css?.fontWeight === 'bold' || css?.backgroundColor)
    )
      candidates.push(r)
  }
  const headings = new Set(candidates.length >= 2 ? candidates : [])
  return (s.index = { columns, rows, headings, hidden })
}

export function query(
  book,
  { i, view = {}, action, operation, cols: selected, column, search, limit, values, parts, cut, clearOnly },
) {
  const s = book.ensure(i),
    { columns, rows, headings, hidden } = indexSheet(book, i)
  const { header = 0, sort, desc, global, sections = true } = view
  const source = (c) => physical(view, c) + 1
  let stale = false
  function read(r, c) {
    const v = book.calculate(i, r, c)
    if (v?.stale) stale = true
    return v
  }
  const cell = (r, c) => read(r, source(c))
  function get(r, c, numeric) {
    const v = cell(r, c)
    return numeric && typeof v?.value === 'number' ? String(v.value) : display(book, v)
  }
  const label = (c) => (header && get(header, c)) || letter(source(c))
  const isHeading = (r) => sections && headings.has(r) && r > header
  const data = (r) => r > header && !isHeading(r) && !hidden.has(r)
  function fill(r, c) {
    const v = cell(r, c)
    const color = v && appearance(book, s, v, r, source(c))?.backgroundColor?.toLowerCase()
    return color && color !== 'transparent' ? color : ''
  }
  if (action === 'colors') {
    // Keep the whole column available even when a filter hides some colors.
    const colors = new Set()
    for (const r of rows) if (data(r)) colors.add(fill(r, column))
    colors.delete('')
    return [...colors]
  }
  if (action === 'fit') {
    const merged = new Set(s.layout.merges.filter(([, c]) => c === source(column)).map(([r]) => r))
    const ctx = typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d')
    let max = 50
    for (const r of rows)
      if (!isHeading(r) && !merged.has(r)) {
        const v = cell(r, column),
          css = book.styles[v?.style]?.css
        if (ctx)
          ctx.font = [
            css?.fontStyle,
            css?.fontWeight,
            css?.fontSize || '14px',
            css?.fontFamily || 'sans-serif',
          ]
            .filter(Boolean)
            .join(' ')
        for (const line of display(book, v).split('\n'))
          max = Math.max(max, (ctx?.measureText(line).width ?? line.length * 8) + 16)
      }
    return Math.min(1000, Math.ceil(max))
  }
  const join = action === 'projection'
  const facet = action === 'values'
  const accept = matches(view, facet ? column : undefined, get, fill)
  const needle = view.filter?.toLowerCase()
  const passes = (r) =>
    accept(r) &&
    (!needle ||
      columns.get(r)?.some((c) =>
        display(book, read(r, c + 1))
          .toLowerCase()
          .includes(needle),
      ))
  if (action === 'hasChoice') {
    const excluded = new Set(values)
    return rows.some((r) => data(r) && !excluded.has(get(r, column)))
  }
  if (facet) {
    const counts = new Map(view.columnFilters?.[column]?.values.map((v) => [v, 0]))
    const found = searchTest(search)
    for (const r of rows)
      if (data(r) && passes(r)) {
        const v = get(r, column)
        counts.set(v, (counts.get(v) || 0) + 1)
      }
    return [...counts]
      .filter(([v]) => found(v))
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, limit)
  }
  const labels = Array.from({ length: projectedWidth(s.layout.end[1], view.columnOrder) }, (_, c) => label(c))
  const filtering = hasFilters(view)
  const sorting = sort != null
  let order = null,
    total = 0
  if (!join && (filtering || sorting)) {
    // Coalesce intersecting vertical merges before moving any rows.
    const blocks = []
    for (const [a, , b] of s.layout.merges.filter(([a, , b]) => a < b).sort(([a], [b]) => a - b)) {
      const prev = blocks.at(-1)
      if (prev && prev[1] >= a) prev[1] = Math.max(prev[1], b)
      else blocks.push([a, b])
    }
    const flat = sorting && global
    order = []
    // Keep the whole preamble, including empty spacers and merged headers.
    let preamble = header
    for (const [a, b] of blocks) if (a <= preamble) preamble = Math.max(preamble, b)
    for (let n = 1; n <= preamble; n++) order.push(n)
    let group = [],
      heading,
      block = 0,
      end = preamble
    function flush() {
      if (!group.length) return
      if (heading && !flat) order.push(heading)
      if (sorting) group.sort((a, b) => compareKeys(a.value, b.value, desc))
      for (const { a, b } of group) for (let n = a; n <= b; n++) order.push(n)
      group = []
    }
    for (const r of rows) {
      if (r <= end) continue
      while (blocks[block]?.[1] < r) block++
      const [a, b] = blocks[block]?.[0] <= r ? blocks[block] : [r, r]
      end = b
      if (a === b && isHeading(r)) {
        if (!flat) {
          flush()
          heading = r
        }
        continue
      }
      let count = 0
      for (let n = a; n <= b; n++) if (columns.has(n) && data(n) && passes(n)) count++
      if (!count) continue
      total += count
      group.push({ a, b, value: sorting ? sortKey(cell(r, sort)?.value, view.numericSort) : '' })
    }
    flush()
  }
  if (action === 'separator' || action === 'transform') {
    const checking = action === 'separator'
    const targets = checking ? [column + 1] : selected
    let separator = null
    const batch = []
    for (const r of order || rows) {
      if (!data(r)) continue
      for (const column of targets) {
        const c = source(column - 1)
        const v = s.cells.get(key(r, c))
        if (!v || v.formula || v.error || v.covered || v.special) continue
        if (checking || operation === 'underscores') {
          if (typeof v.value !== 'string') continue
          if (checking) {
            if (v.value.includes('-')) return '-'
            if (v.value.includes('_')) separator = '_'
          } else if (v.value.includes('-')) {
            batch.push({ i, r, c, input: "'" + v.value.replaceAll('-', '_') })
            if (batch.length > 50000) throw Error('Change up to 50,000 cells at once')
          }
          continue
        }
        const shown = display(book, v)
        let input = transformNumber(shown, operation)
        const numeric = typeof v.value === 'number'
        if (numeric) {
          // Never use a rounded display value as the underlying number.
          if (!decimalNumber.test(shown.trim())) continue
          if (input === shown && (operation !== 'truncate' || Number.isInteger(v.value))) continue
          input = String(operation === 'truncate' ? Math.trunc(v.value) : v.value)
        } else {
          if (input === shown || typeof v.value !== 'string') continue
          // Preserve grouped text and identifiers that cannot round-trip as numbers.
          if (String(Number(input)) !== input) input = "'" + input
        }
        const edit = { i, r, c, input }
        if (numeric && shown !== String(v.value) && (operation === 'strip' || shown.includes('.')))
          edit.plain = true
        batch.push(edit)
        if (batch.length > 50000) throw Error('Change up to 50,000 cells at once')
      }
    }
    return checking ? separator : batch
  }
  if (action === 'selection') {
    const cols = indices(parts, 1)
    const output = [],
      batch = []
    const explicit = parts.filter((p) => p.kind !== 'column')
    if (size(explicit) > 50000) throw Error('Select up to 50,000 cells')
    const candidates = new Set(indices(explicit, 0))
    if (parts.some((p) => p.kind === 'column')) {
      if (order)
        order.forEach((r, j) => {
          if (data(r) && columns.has(r)) candidates.add(j + 1)
        })
      else for (const r of rows) if (data(r)) candidates.add(r)
    }
    let count = 0
    for (const n of [...candidates].sort((a, b) => a - b)) {
      const r = order ? order[n - 1] : n
      if (!r) continue
      const present = parts.filter(
        ({ box: [a, , d], kind }) => n >= a && n <= d && (kind !== 'column' || (data(r) && columns.has(r))),
      )
      if (!present.length) continue
      if (!clearOnly && cols.length > 1 && output.length * cols.length >= 5000000)
        throw Error('Copy a smaller selection')
      const values = cols.map((c) => {
        const part = present.find(({ box: [, b, , e] }) => b <= c && c <= e)
        if (!part) return ''
        count++
        if (cut) {
          if (count > 50000) throw Error('Select up to 50,000 cells')
          batch.push({ i, r, c: source(c - 1), input: '' })
          if (clearOnly) return ''
        }
        return part.kind === 'column' ? get(r, c - 1) : inputValue(s.cells.get(key(r, source(c - 1))))
      })
      if (!clearOnly) output.push(values)
    }
    return { text: Papa.unparse(output, { delimiter: '\t' }), ...summary(parts, output.length, count), batch }
  }
  if (action === 'column') {
    const output = []
    for (const r of order || rows) if (data(r)) output.push([get(r, column)])
    return output
  }
  if (join || action === 'results') {
    const ids = join ? rows.filter((r) => r > header && !isHeading(r)) : (order || rows).filter(data)
    if ((ids.length + 1) * labels.length > 1500000 || (join && labels.length > 1900))
      throw Error('Too many cells. Choose a smaller snapshot range.')
    const output = join ? [labels] : header ? [labels.map((_, c) => get(header, c))] : []
    let size = 0
    for (const r of ids)
      output.push(
        labels.map((_, c) => {
          const v = get(r, c)
          if ((size += v.length) > 64000000) throw Error('Choose a smaller range.')
          return v
        }),
      )
    return { rows: output, stale }
  }
  const count = rows.reduce((sum, r) => sum + Number(data(r)), 0)
  return { order, total: filtering ? total : count, count, labels, stale, hasSections: !!headings.size }
}
