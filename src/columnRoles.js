export const canonical = (name) => name.trim().toLowerCase()
export function sharedColumns(a, b) {
  const index = (s) => {
    const m = new Map()
    s.columns.forEach((name, i) => {
      const key = canonical(s.headers?.[i] ?? name)
      if (!m.has(key)) m.set(key, [])
      m.get(key).push(name)
    })
    return m
  }
  const left = index(a),
    right = index(b),
    shared = [],
    excluded = []
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const x = left.get(key) || [],
      y = right.get(key) || []
    if (key && x.length === 1 && y.length === 1) shared.push({ left: x[0], right: y[0] })
    else
      excluded.push({
        name: [...new Set([...x, ...y])].join(', '),
        reason: !key
          ? 'Empty header'
          : x.length > 1 || y.length > 1
            ? 'Ambiguous'
            : x.length
              ? 'Before only'
              : 'After only',
      })
  }
  return { shared, excluded }
}
export function suggest(shared, profiles) {
  return shared
    .filter((f) => profiles[0].includes(f.left) && profiles[1].includes(f.right))
    .sort((a, b) => {
      const score = (f) => (/(id|number|code|sku|key|no|#)$/i.test(f.left) ? 1 : 0)
      return score(b) - score(a)
    })[0]?.left
}
export function restoreRoles(shared, saved = []) {
  const prior = new Map(saved.map((f) => [canonical(f.left), f.role]))
  return shared.map((f) => ({ ...f, role: prior.get(canonical(f.left)) || 'Compare' }))
}

export function remapScope(before, after) {
  const { shared } = sharedColumns(before, after)
  const map = new Map(shared.map((f) => [before.columns.indexOf(f.left), after.columns.indexOf(f.right)]))
  const { filter, columnFilters = {}, tableFilter = [], repeated } = before.scope
  if (repeated || (filter && (map.size !== before.columns.length || map.size !== after.columns.length)))
    return null
  const entries = Object.entries(columnFilters)
  const needed = [
    ...entries.map(([i]) => Number(i)),
    ...tableFilter.flatMap((g) => g.rules.map((r) => r.column)),
  ]
  if (needed.some((i) => !map.has(i))) return null
  return {
    filter,
    columnFilters: Object.fromEntries(entries.map(([i, v]) => [map.get(Number(i)), v])),
    tableFilter: tableFilter.map((g) => ({
      ...g,
      rules: g.rules.map((r) => ({ ...r, column: map.get(r.column) })),
    })),
  }
}
