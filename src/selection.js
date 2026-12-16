import Papa from 'papaparse'
import { bounds, selectionStyle } from './range.js'

// Disjoint rectangles keep whole columns cheap even after individual cells are removed.
export function subtract(part, cut) {
  const [a, b, d, e] = part.box
  const [u, v, w, z] = cut
  if (w < a || u > d || z < b || v > e) return [part]
  const top = Math.max(a, u),
    bottom = Math.min(d, w)
  return [
    [a, b, u - 1, e],
    [w + 1, b, d, e],
    [top, b, bottom, v - 1],
    [top, z + 1, bottom, e],
  ]
    .filter(([r, c, y, x]) => r <= y && c <= x)
    .map((box) => ({ ...part, box }))
}
export function covered(parts, box) {
  let gaps = [{ box }]
  for (const part of parts) {
    gaps = gaps.flatMap((g) => subtract(g, part.box))
    if (!gaps.length) return true
  }
  return false
}
export function pick(previous, range, kind = 'cells', add = false) {
  const box = bounds(range)
  const old = add ? previous?.parts || [] : []
  const parts = old.flatMap((p) => subtract(p, box))
  if (!covered(old, box))
    parts.push({ box, kind, block: kind === 'row' || (kind === 'cells' && box[1] !== box[3]) })
  if (
    parts.length &&
    !parts.some(({ box: [a, b, d, e] }) => range[0] >= a && range[0] <= d && range[1] >= b && range[1] <= e)
  ) {
    const [r, c] = parts.at(-1).box
    range = [r, c, r, c]
  }
  return { parts, range }
}
export function highlight(selection, r, c, y = r, x = c) {
  const part = selection?.parts.find(({ box: [a, b, d, e] }) => r <= d && c <= e && y >= a && x >= b)
  if (!part) return {}
  return selectionStyle(part.box, r, c, y, x, part.kind === 'column', selection.range)
}
export function indices(parts, axis) {
  const spans = parts.map(({ box }) => [box[axis], box[axis + 2]]).sort((a, b) => a[0] - b[0])
  const ids = []
  for (const [a, b] of spans) for (let n = Math.max(a, (ids.at(-1) ?? -1) + 1); n <= b; n++) ids.push(n)
  return ids
}
export function size(parts) {
  return parts.reduce((sum, { box: [a, b, d, e] }) => sum + (d - a + 1) * (e - b + 1), 0)
}
export function summary(parts, rowCount, count = size(parts), multiple = false) {
  const columns = new Set(parts.filter((p) => p.kind === 'column').map((p) => p.box[1]))
  const rows = multiple || columns.size > 1 || parts.some((p) => p.block)
  return { rows, count: rows ? rowCount : count }
}
// Use the union of occupied row positions, but independent column axes per table.
export function combine(tables) {
  const parts = tables.flatMap((t) => t.parts)
  const rows = indices(parts, 0)
  const data = rows.map((r) =>
    tables.flatMap(({ parts, cols, get }) =>
      cols.map((c) =>
        parts.some(({ box: [a, b, d, e] }) => a <= r && r <= d && b <= c && c <= e) ? (get(r, c) ?? '') : '',
      ),
    ),
  )
  return {
    text: Papa.unparse(data, { delimiter: '\t' }),
    ...summary(
      parts,
      rows.length,
      size(parts),
      tables.filter((t) => t.parts.some((p) => p.kind === 'column')).length > 1,
    ),
  }
}
