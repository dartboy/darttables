import { field } from './data.js'

// Limit by logical record before expanding rows. Search either half of a pair.
export function blockQuery(sheet) {
  const { category, indices = [], filter, sort, desc, offset = 0, columns, groups } = sheet
  const clauses = [],
    args = []
  if (category) {
    clauses.push('category=?')
    args.push(category)
  }
  if (indices.length) {
    clauses.push('(SELECT 1 FROM json_each(indices) WHERE value IN (SELECT value FROM json_each(?)) LIMIT 1)')
    args.push(JSON.stringify(indices))
  }
  if (filter) {
    clauses.push(
      '(SELECT 1 FROM rows WHERE rid BETWEEN lo AND hi AND (' +
        columns.map((_, i) => 'instr(lower(' + field(i) + '),lower(?))').join(' OR ') +
        ') LIMIT 1)',
    )
    args.push(...columns.map(() => filter))
  }
  const from = ' FROM blocks' + (clauses.length ? ' WHERE ' + clauses.join(' AND ') : '')
  const order = ' ORDER BY ' + (sort == null ? '' : 'val ' + (desc ? 'DESC' : 'ASC') + ',') + 'gid'
  const select =
    'SELECT *' +
    (sort == null ? '' : ', (SELECT ' + field(sort) + ' FROM rows WHERE rid=lo) val') +
    from +
    order
  const rows = (page) =>
    'WITH chosen AS MATERIALIZED (' +
    select +
    (page ? ' LIMIT 50 OFFSET ?' : '') +
    ') SELECT rid,' +
    columns.map((_, i) => field(i)).join(',') +
    (page ? ',gid,category,indices,lo' : '') +
    ' FROM chosen CROSS JOIN rows WHERE rid BETWEEN lo AND hi' +
    order +
    ',rid'
  // Unsorted exports can walk blocks directly, without a materialized copy of the report.
  const sql =
    sort == null
      ? 'SELECT rid,' +
        columns.map((_, i) => field(i)).join(',') +
        ' FROM blocks CROSS JOIN rows WHERE rid BETWEEN lo AND hi' +
        (clauses.length ? ' AND ' + clauses.join(' AND ') : '') +
        ' ORDER BY gid,rid'
      : rows(false)
  return {
    sql,
    args,
    page(query) {
      const total = clauses.length ? query('SELECT count(*)' + from, args)[0][0] : groups.count
      const counts = clauses.length ? columns.map(() => 0) : groups.counts
      if (clauses.length)
        for (const [i, n] of query(
          'SELECT value,count(*) FROM (SELECT indices' + from + '),json_each(indices) GROUP BY value',
          args,
        ))
          counts[i] = n
      const data = query(rows(true), [...args, offset]).map((r) => {
        const [gid, kind, list, first] = r.splice(columns.length + 1)
        return { gid, kind, indices: JSON.parse(list), first: r.shift() === first, values: r }
      })
      return { total, counts, data }
    },
  }
}
