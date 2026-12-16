import { arrange } from './columns.js'
import { matches, compareKeys, sortKey } from './filters.js'
import Papa from 'papaparse'
import { labels } from './data.js'
import { letter } from './book/core.js'

export const letters = (n) => Array.from({ length: n }, (_, i) => letter(i + 1))
export const headings = (values) => labels(values.map((v, i) => v.trim() || letter(i + 1)))
export const normalize = (value) => value.trim().toLowerCase()

export function clipboardRows(text) {
  if (!text?.trim()) throw Error('No values to paste')
  const raw = text.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  const parse = (quotes) =>
    Papa.parse(raw, { delimiter: '\t', newline: '\n', quoteChar: quotes ? '"' : '\0' })
  const parsed = parse(true)
  const rows = parsed.errors.length ? parse(false).data : parsed.data
  const width = rows.reduce((n, row) => Math.max(n, row.length), 0)
  if (width > 1900 || width * rows.length > 5000000)
    throw Error('Paste a smaller range (up to 1,900 columns and 5 million cells).')
  for (const row of rows) while (row.length < width) row.push('')
  return rows
}

export function describe(rows, width) {
  if (width !== 1) return { count: rows.length }
  const counts = new Set()
  let values = 0
  for (const [v] of rows) {
    const key = normalize(v)
    if (!key) continue
    counts.add(key)
    values++
  }
  return { count: rows.length, values, unique: counts.size }
}

export function deduplicate(rows) {
  const seen = new Set()
  return rows.filter((row) => {
    const key = row.length === 1 ? normalize(row[0]) : JSON.stringify(row)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function comparison(inputs, lists) {
  const [a, b] = inputs.map((s) => s.name?.trim())
  const names = a && b && normalize(a) !== normalize(b)
  const flags = [
    'In both',
    'Not in ' + (names ? b : 'Pasted list 2'),
    'Not in ' + (names ? a : 'Pasted list 1'),
  ]
  const counts = [0, 0, 0]
  const found = new Map()
  lists.forEach((rows, i) => {
    for (const [v] of rows) {
      const key = normalize(v)
      if (!key) continue
      if (!found.has(key)) found.set(key, { v, mask: 0 })
      found.get(key).mask |= 1 << i
    }
  })
  const rows = Array.from(found.values(), ({ v, mask }) => {
    const index = mask === 3 ? 0 : mask
    counts[index]++
    return [v, flags[index]]
  })
  return { rows, flags, counts }
}

// Indexed by original row ID and column, independent of each grid's filters and sort.
export function tableComparison([a, b], left, right) {
  const x = a.matchColumn ?? 0
  const y = b.matchColumn ?? 0
  const headers = new Map(b.columns.map((name, i) => [normalize(name), i]))
  const pairs = [[x, y]]
  a.columns.forEach((name, i) => {
    const j = headers.get(normalize(name))
    if (i !== x && j != null && j !== y) pairs.push([i, j])
  })
  // Zero means missing. Pair duplicate keys in paste order, skipping blank keys.
  const marks = [a, b].map(({ count, columns }) => new Uint8Array(count * columns.length))
  const first = new Map()
  const next = new Int32Array(left.length)
  for (let i = left.length - 1; i >= 0; i--) {
    const key = normalize(left[i][x])
    if (!key) continue
    next[i] = first.get(key) ?? -1
    first.set(key, i)
  }
  let r = 0
  for (const row of right) {
    const key = normalize(row[y])
    const l = first.get(key)
    if (l != null && l >= 0) {
      first.set(key, next[l])
      for (const [i, j] of pairs) {
        const mark = i === x || left[l][i] === row[j] ? 1 : 2
        marks[0][l * a.columns.length + i] = mark
        marks[1][r * b.columns.length + j] = mark
      }
    }
    r++
  }
  return marks
}

// A final newline positions the caret without adding an extra record.
export function listRows(text) {
  if (!text.trim()) return []
  const rows = clipboardRows(text)
  if (rows[0].length > 1) throw Error('Paste one column, or use Replace list to choose a column.')
  return rows
}

export function previewComparison(tables, index, text, other) {
  const draft = listRows(text)
  const result = tables[2]
  const { rows, counts } = comparison(tables, index ? [other, draft] : [draft, other])
  const accept = matches(result)
  const search = result.filter?.toLowerCase()
  const visible = []
  rows.forEach((row, i) => {
    if (result.columnOrder) row = result.columnOrder.map((j) => row[j])
    if (accept(row) && (!search || row.some((v) => v.toLowerCase().includes(search))))
      visible.push([i + 1, ...row])
  })
  if (result.sort != null) {
    const key = (row) => sortKey(row[result.sort + 1], result.numericSort)
    visible.sort((a, b) => compareKeys(key(a), key(b), result.desc))
  }
  const offset = result.offset < visible.length ? result.offset : 0
  return {
    stats: describe(draft, 1),
    counts,
    offset,
    total: visible.length,
    rows: visible.slice(offset, offset + 100),
  }
}

// Build a new dataset before publishing metadata. Older versions remain available for undo.
export function scratchData(m, read) {
  const { op, inputs = [] } = m
  if (op === 'compare') {
    const { rows, flags, counts } = comparison(
      inputs,
      inputs.map((_, i) => read(i)),
    )
    return {
      rows,
      meta: {
        name: inputs.map((sheet) => sheet.name).join(' vs '),
        source: true,
        columns: ['Value', 'Flag'],
        flags,
        counts,
      },
    }
  }
  if (op === 'paste') {
    let rows = clipboardRows(m.text)
    if (m.single && rows[0].length > 1) {
      if (m.column == null)
        return { choices: letters(rows[0].length).map((v, i) => v + ' · ' + rows[0][i].slice(0, 50)) }
      rows = rows.map((row) => [row[m.column]])
    }
    const columns = letters(rows[0].length)
    if (m.table && rows[0].length < 2) throw Error('Paste a table with at least two columns.')
    const name = (columns.length > 1 ? 'Pasted table ' : 'Pasted list ') + ((m.index ?? 0) + 1)
    if (m.workflowInput || m.table) {
      const first = m.headers ? rows.shift() : undefined
      return {
        rows,
        meta: {
          name: m.workflowInput ? m.name : name,
          columns: first ? headings(first) : columns,
          first,
          previous: first ? columns : undefined,
        },
      }
    }
    return { rows, meta: { name: m.name || name, custom: !!m.name, columns } }
  }
  const meta = { ...inputs[0] }
  // A rebuilt scratch dataset stores the displayed columns in their new order.
  delete meta.columnOrder
  if (op === 'columns') {
    const patch = arrange({ ...meta, matchColumn: meta.matchColumn ?? 0 }, m.from, m.to)
    const rows = read(0).map((row) => patch.columnOrder.map((i) => row[i]))
    delete patch.columnOrder
    return { rows, meta: { ...meta, ...patch } }
  }
  if (op === 'list') return { rows: listRows(m.text), meta }
  if (op !== 'edit') meta.offset = 0
  let rows = read(0)
  if (op === 'edit') rows[m.rid - 1][m.col] = m.value
  if (op === 'deduplicate') rows = deduplicate(rows)
  if (op === 'header') {
    if (meta.first) {
      rows.unshift(meta.first)
      meta.columns = meta.previous
      meta.manual = meta.previousManual
      delete meta.first
      delete meta.previous
    } else {
      meta.previous = meta.columns
      meta.previousManual = meta.manual
      meta.first = rows.shift()
      meta.columns = headings(meta.first)
    }
  }
  return { rows, meta }
}
