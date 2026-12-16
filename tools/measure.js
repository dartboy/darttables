export async function measure(query) {
  const report = {}
  async function timed(key, sql) {
    const start = performance.now()
    const rows = await query(sql)
    report[key + 'Ms'] = Math.round(performance.now() - start)
    return rows
  }
  for (let i = 0; i < 5; i++) await timed('index' + i, 'CREATE INDEX idx' + i + ' ON t' + i + '(ref)')
  await query('BEGIN')
  await query("UPDATE t0 SET zone='changed' WHERE ref='0000000010'")
  await query('ROLLBACK')
  report.rollback = Number((await query("SELECT count(*) FROM t0 WHERE zone='changed'"))[0][0]) === 0
  report.lookup = Number((await timed('lookup', "SELECT count(*) FROM t0 WHERE ref='0000000010'"))[0][0])
  report.page = (await timed('page', 'SELECT * FROM t0 ORDER BY ref LIMIT 200')).length
  const groups = await timed(
    'grouped',
    'SELECT zone,count(*) FROM (SELECT zone FROM t0 LIMIT 1000000) s GROUP BY zone',
  )
  report.groupedRows = groups.reduce((n, row) => n + Number(row[1]), 0)
  const sql =
    'SELECT count(*) FROM t0 JOIN t1 USING(ref) JOIN t2 USING(ref) JOIN t3 USING(ref) JOIN t4 USING(ref)'
  await timed('cold', sql)
  report.count = Number((await timed('warm', sql))[0][0])
  return report
}
