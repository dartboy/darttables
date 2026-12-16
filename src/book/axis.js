// Prefix offsets make jumps across hidden and variable-sized rows logarithmic.
export function axis(count, base, overrides, frozen) {
  frozen = Number.isInteger(frozen) && frozen > 0 ? Math.min(count, frozen) : 0
  const size = new Float64Array(count + 1).fill(base)
  for (const [a, b, v] of overrides) size.fill(v, a, Math.min(b, count) + 1)
  size[0] = 0
  for (let i = 1; i <= count; i++)
    size[i] = size[i - 1] + (size[i] === 0 ? 0 : Math.max(12, Math.min(1000, size[i] || base)))
  const at = (n) => size[Math.min(n - 1, count)] || 0
  const span = (a, b = a) => at(b + 1) - at(a)
  function visible(scroll, extent) {
    let lo = 1,
      hi = count + 1
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (size[m] <= scroll) lo = m + 1
      else hi = m
    }
    const ids = []
    for (let i = 1; i <= Math.min(frozen, count) && at(i) < extent; i++) if (span(i)) ids.push(i)
    for (let i = Math.max(frozen + 1, lo); i <= count && at(i) < scroll + extent; i++)
      if (span(i)) ids.push(i)
    return ids
  }
  return { at, span, visible, count, total: size[count], frozen }
}

export function projectLayout(layout, order) {
  if (!order) return layout
  const positions = new Map(order.map((r, j) => [r, j + 1]))
  const h = [],
    merges = []
  for (const [a, b, value] of layout.h) {
    for (let r = a; r <= b; r++) {
      const n = positions.get(r)
      if (n) h.push([n, n, value])
    }
  }
  for (const [a, c, b, d] of layout.merges) {
    if (positions.has(a) && positions.has(b)) merges.push([positions.get(a), c, positions.get(b), d])
  }
  let frozen = 0
  while (order[frozen] <= layout.freeze[0]) frozen++
  return { ...layout, h, merges, freeze: [frozen, layout.freeze[1]] }
}

// Preserve source addresses for formulas, widths and edits while projecting the view.
export function projectedWidth(count, order) {
  if (!order || count >= order.length) return count
  for (let j = order.length - 1; j >= 0; j--) if (order[j] < count) return j + 1
  return 0
}

export function projectColumns(layout, order) {
  if (!order) return layout
  const positions = new Map(order.map((c, j) => [c + 1, j + 1]))
  const at = (c) => positions.get(c) ?? c
  const widths = new Map()
  for (const [a, b, w] of layout.w) for (let c = a; c <= b; c++) widths.set(at(c), w)
  const merges = []
  for (const [r, a, y, b] of layout.merges) {
    // Keep merged cells only while their source span remains intact.
    let end = a
    while (end < b && at(end + 1) === at(end) + 1) end++
    if (end === b) merges.push([r, at(a), y, at(b)])
  }
  return {
    ...layout,
    end: [layout.end[0], projectedWidth(layout.end[1], order)],
    w: Array.from(widths, ([c, w]) => [c, c, w]),
    merges,
  }
}
