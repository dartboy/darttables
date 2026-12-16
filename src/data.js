import { physical } from './columns.js'
import { badges, conditions, expression, isFlags, predicate, searchTest } from './filters.js'
export function identifier(s) {
  return '"' + String(s).replaceAll('"', '""') + '"'
}
export function labels(values) {
  const seen = new Set()
  return values.map((v, i) => {
    const base = v.trim() || 'Column ' + (i + 1)
    let label = base
    for (let k = 2; seen.has(label.toLowerCase()); k++) label = base + ' (' + k + ')'
    seen.add(label.toLowerCase())
    return label
  })
}
export function field(i, sheet) {
  if (sheet) i = physical(sheet, i)
  if (!Number.isInteger(i) || i < 0) throw Error('Invalid column')
  return 'c' + i
}
export function view(sheet, skip) {
  const { filter = '', sort, desc } = sheet
  const clauses = [],
    args = [],
    checks = []
  if (sheet.repeated) clauses.push('rid IN (SELECT rid FROM repeated)')
  if (sheet.output && sheet.related) {
    const { column, value } = sheet.related
    clauses.push(field(sheet.columns.indexOf(column), sheet) + '=?')
    args.push(value)
  }
  if (filter) {
    clauses.push(
      '(' +
        sheet.columns.map((_, i) => 'instr(lower(' + field(i, sheet) + '),lower(?))>0').join(' OR ') +
        ')',
    )
    args.push(...sheet.columns.map(() => filter))
  }
  for (const [key, { values, exclude }] of Object.entries(sheet.columnFilters || {})) {
    const i = Number(key)
    if (i === skip) continue
    const col = field(i, sheet)
    if (values.length || exclude) {
      const set = ' IN (SELECT value FROM json_each(?))'
      const test = isFlags(sheet, i)
        ? 'EXISTS (SELECT 1 FROM ' + badges(col) + ' WHERE value' + set + ')'
        : col + set
      clauses.push((exclude ? 'NOT ' : '') + test)
      args.push(JSON.stringify(values))
    }
  }
  for (const { groups, column } of conditions(sheet, skip)) {
    clauses.push(
      expression(
        groups,
        (rule) => {
          args.push(checks.push(predicate(rule)) - 1)
          return 'filter_match(?, ' + field(rule.column ?? column, sheet) + ')'
        },
        (op, parts) => '(' + parts.join(' ' + op + ' ') + ')',
      ),
    )
  }
  const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : ''
  const order =
    ' ORDER BY ' +
    (sort == null
      ? ''
      : 'sort_key(' + field(sort, sheet) + ')' + (desc ? ' DESC' : ' ASC') + ' NULLS LAST,') +
    'rid'
  return { where, order, args, checks }
}

export function valueSource(sheet, i) {
  const col = field(i, sheet)
  return isFlags(sheet, i)
    ? 'SELECT b.value AS v FROM rows, ' + badges(col) + ' b'
    : 'SELECT ' + col + ' AS v FROM rows'
}
export function distinctQuery(sheet, i, search, limit) {
  const { where, args, checks } = view(sheet, i)
  const source = valueSource(sheet, i)
  // Retain explicit choices that have no remaining matches under other filters.
  const sql =
    'WITH available AS (' +
    source +
    where +
    '), counts AS (' +
    'SELECT v, count(*) AS n FROM available GROUP BY v UNION ALL SELECT value,0 FROM json_each(?)) ' +
    'SELECT v,sum(n) FROM counts ' +
    (search.length ? 'WHERE filter_match(?,v) ' : '') +
    'GROUP BY v ORDER BY v LIMIT ?'
  args.push(JSON.stringify(sheet.columnFilters?.[i]?.values || []))
  if (search.length) args.push(checks.push(searchTest(search)) - 1)
  args.push(limit ?? -1)
  return { sql, args, checks }
}
export function joinSQL(left, right, a, b, kind) {
  const select = (s, p) => s.columns.map((_, i) => p + '.' + field(i, s))
  const leftKey = 'l.' + field(a, left),
    rightKey = 'r.' + field(b, right)
  const clause = { inner: 'INNER', left: 'LEFT', full: 'FULL', compare: 'FULL' }[kind]
  if (!clause) throw Error('Unsupported join')
  const columns = [...select(left, 'l'), ...select(right, 'r')]
  const names = labels([...left.columns, ...right.columns])
  let where = ''
  if (kind === 'compare') {
    const common = left.columns.flatMap((v, i) => {
      const j = right.columns.indexOf(v)
      return i === a || j < 0 || j === b ? [] : ['l.' + field(i, left) + ' IS NOT r.' + field(j, right)]
    })
    columns.unshift(
      "CASE WHEN l.rid IS NULL THEN 'Right only' WHEN r.rid IS NULL THEN 'Left only' ELSE 'Changed' END",
    )
    names.unshift('Difference')
    where = ' WHERE ' + ['l.rid IS NULL', 'r.rid IS NULL', ...common].join(' OR ')
  }
  return {
    columns: labels(names),
    select: columns.map((x, i) => 'coalesce(' + x + ",'') AS " + field(i)).join(','),
    from: ' FROM s0.rows l ' + clause + ' JOIN s1.rows r ON ' + leftKey + '=' + rightKey + where,
  }
}
