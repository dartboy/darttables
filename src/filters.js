export function hasFilters(sheet) {
  return !!(
    sheet.repeated ||
    sheet.filter ||
    sheet.tableFilter?.length ||
    Object.keys(sheet.columnFilters || {}).length
  )
}

export const operators = [
  'contains',
  'does not contain',
  'starts with',
  'ends with',
  'equals',
  'does not equal',
  'is blank',
  'is not blank',
  'greater than',
  'greater than or equal',
  'less than',
  'less than or equal',
]
export const unary = (op) => op === 'is blank' || op === 'is not blank'
const numeric = (op) => operators.indexOf(op) >= 8
function number(value) {
  const text = value.trim()
  const n = Number(text)
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) && Number.isFinite(n) ? n : NaN
}
export function invalid({ op, value }) {
  if (unary(op)) return false
  return numeric(op) ? Number.isNaN(number(value)) : !value
}
export function predicate({ op, value }) {
  const target = numeric(op) ? number(value) : value.toLowerCase()
  switch (op) {
    case 'contains':
      return (v) => v.toLowerCase().includes(target)
    case 'does not contain':
      return (v) => !v.toLowerCase().includes(target)
    case 'starts with':
      return (v) => v.toLowerCase().startsWith(target)
    case 'ends with':
      return (v) => v.toLowerCase().endsWith(target)
    case 'equals':
      return (v) => v.toLowerCase() === target
    case 'does not equal':
      return (v) => v.toLowerCase() !== target
    case 'is blank':
      return (v) => v === ''
    case 'is not blank':
      return (v) => v !== ''
    case 'greater than':
      return (v) => number(v) > target
    case 'greater than or equal':
      return (v) => number(v) >= target
    case 'less than':
      return (v) => number(v) < target
    case 'less than or equal':
      return (v) => number(v) <= target
    default:
      throw Error('Invalid filter operator')
  }
}

// Each connector belongs to the item on its right. Split on OR before folding AND.
export function expression(groups, leaf, combine) {
  function level(items, render) {
    const parts = [[]]
    items.forEach((item, i) => {
      if (i && item.or) parts.push([])
      parts.at(-1).push(render(item))
    })
    const join = (op, items) => (items.length === 1 ? items[0] : combine(op, items))
    return join(
      'OR',
      parts.map((part) => join('AND', part)),
    )
  }
  return level(groups, (group) => level(group.rules, leaf))
}
// A facet ignores its own column filter, but always respects the table expression.
export function* conditions(sheet, skip) {
  for (const [key, { groups }] of Object.entries(sheet.columnFilters || {})) {
    const column = Number(key)
    if (column !== skip && groups.length) yield { groups, column }
  }
  if (sheet.tableFilter?.length) yield { groups: sheet.tableFilter }
}
export function matches(sheet, skip, get = (row, i) => row[i], fill) {
  const tests = []
  for (const [key, { values, exclude, colors }] of Object.entries(sheet.columnFilters || {})) {
    const i = Number(key)
    if (i === skip) continue
    if (colors?.length && fill) {
      const selected = new Set(colors)
      tests.push((row) => selected.has(fill(row, i)))
    }
    const set = new Set(values)
    if (set.size || exclude) tests.push((row) => set.has(get(row, i)) !== exclude)
  }
  for (const { groups, column } of conditions(sheet, skip)) {
    tests.push(
      expression(
        groups,
        (rule) => {
          const check = predicate(rule)
          return (row) => check(get(row, rule.column ?? column, numeric(rule.op)))
        },
        (op, parts) => (row) => (op === 'AND' ? parts.every((fn) => fn(row)) : parts.some((fn) => fn(row))),
      ),
    )
  }
  return (row) => tests.every((fn) => fn(row))
}
export const isFlags = (sheet, i) => sheet.flags?.column === sheet.columns[i]
export function badges(col) {
  return "json_each('[' || replace(json_quote(" + col + "),' · ','\",\"') || ']')"
}
export function searchTest(search) {
  if (Array.isArray(search)) {
    const set = new Set(search)
    return (value) => set.has(value)
  }
  const needle = search.toLowerCase()
  return (value) => value.toLowerCase().includes(needle)
}
export const pageSize = 200
export function listValues(sheet, rows, i, search, limit) {
  const counts = new Map(sheet.columnFilters?.[i]?.values.map((v) => [v, 0]))
  const accept = matches(sheet, i),
    found = searchTest(search)
  for (const row of rows) if (accept(row)) counts.set(row[i], (counts.get(row[i]) || 0) + 1)
  return [...counts]
    .filter(([v]) => found(v))
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, limit)
}

// SQLite orders numbers before text. Use the same keys and stable ties in memory.
export function sortKey(value, numeric) {
  const text = String(value ?? '')
  if (!text.trim()) return null
  if (numeric) {
    const n = number(text)
    if (!Number.isNaN(n)) return n
  }
  return text.toLowerCase()
}

export function compareKeys(a, b, desc) {
  if (a === b) return 0
  if (a == null || b == null) return a == null ? 1 : -1
  if (typeof a !== typeof b) return typeof a === 'number' ? -1 : 1
  return (a < b ? -1 : 1) * (desc ? -1 : 1)
}
