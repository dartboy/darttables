export function moved(items, from, to) {
  const result = items.slice()
  const [item] = result.splice(from, 1)
  if (to != null) result.splice(to, 0, item)
  return result
}

export const physical = (sheet, index) => sheet.columnOrder?.[index] ?? index

// Map display positions back to stable storage positions. Undo inserts the
// missing column from history, keeping subsequent changes to other columns.
export function arrange(sheet, from, to, restore) {
  const n = sheet.columns.length
  const valid = (i) => Number.isInteger(i) && i >= 0 && i < n
  const positions = sheet.columns.map((_, i) => i)
  let indices
  if (restore) indices = positions.toSpliced(to, 0, null)
  else {
    if (!valid(from) || (to !== null && !valid(to))) throw Error('Invalid column')
    if (to === null && n === 1) throw Error('Keep at least one column in the table.')
    indices = moved(positions, from, to)
  }
  const patch = {
    columnOrder: indices.map((i, j) => (i === null ? physical(restore, j) : physical(sheet, i))),
  }
  const values = (key) => indices.map((i, j) => (i === null ? restore[key]?.[j] : sheet[key]?.[i]))
  for (const key of ['columns', 'headers', 'first', 'previous'])
    if (Array.isArray(sheet[key])) patch[key] = values(key)
  for (const key of ['columnFilters', 'widths'])
    if (sheet[key] || restore?.[key])
      patch[key] = Object.fromEntries(values(key).flatMap((v, j) => (v == null ? [] : [[j, v]])))
  if (sheet.tableFilter)
    patch.tableFilter = sheet.tableFilter
      .map((group) => ({
        ...group,
        rules: group.rules.flatMap((rule) => {
          const column = indices.indexOf(rule.column)
          return column < 0 ? [] : [{ ...rule, column }]
        }),
      }))
      .filter((group) => group.rules.length)
  if (restore?.tableFilter && JSON.stringify(sheet.tableFilter) === JSON.stringify(restore.remainingRules))
    patch.tableFilter = restore.tableFilter
  if (sheet.sort != null) {
    const sort = indices.indexOf(sheet.sort)
    patch.sort = sort < 0 ? null : sort
  } else if (restore && restore.sort === to) patch.sort = to
  if (sheet.matchColumn != null) patch.matchColumn = Math.max(0, indices.indexOf(sheet.matchColumn))
  return patch
}
