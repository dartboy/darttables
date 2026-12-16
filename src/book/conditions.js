export function appearance(book, s, cell, r, c) {
  const css = book.styles[cell.style]?.css
  for (const rule of s.rules) {
    if (!rule.areas.some(([a, b, y, x]) => r >= a && r <= y && c >= b && c <= x)) continue
    const [a, b] = rule.values.map(Number),
      v = cell.value
    if (typeof v !== 'number' || !Number.isFinite(a)) continue
    if (
      {
        equal: v === a,
        notEqual: v !== a,
        lessThan: v < a,
        lessThanOrEqual: v <= a,
        greaterThan: v > a,
        greaterThanOrEqual: v >= a,
        between: v >= a && v <= b,
        notBetween: v < a || v > b,
      }[rule.op]
    )
      return { ...css, ...book.diff[rule.style] }
  }
  if (book.format === 'ods' && typeof cell.value === 'number') {
    for (const [op, n, name] of book.styles[cell.style]?.conditions || []) {
      const v = cell.value
      if ({ '=': v === n, '!=': v !== n, '<': v < n, '>': v > n, '<=': v <= n, '>=': v >= n }[op])
        return { ...css, ...book.styles[name]?.css }
    }
  }
  return css
}
