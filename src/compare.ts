// Legacy fixture for the workflow benchmark and SQL regression tests only.
import { defineWorkflow, checkbox } from 'darttables'

// SQLite BINARY orders UTF-8 text by Unicode scalar, unlike JS UTF-16 comparisons.
export function compareKeys(a, b, n) {
  for (let i = 0; i < n; i++) {
    const x = a['v' + i],
      y = b['v' + i]
    if (x === y) continue
    for (let j = 0; j < Math.min(x.length, y.length); j++) {
      const d = x.codePointAt(j) - y.codePointAt(j)
      if (d) return d
    }
    return x.length - y.length
  }
  return 0
}

export default defineWorkflow({
  api: 2,
  id: 'compare',
  name: 'Compare CSVs',
  description: 'Match records by key and highlight changes between two exports.',
  sources: { before: { label: 'Before', columns: [] }, after: { label: 'After', columns: [] } },
  paired: { roles: ['before', 'after'], action: 'Compare with…', submit: 'Compare files' },
  inputs: [
    {
      name: 'fields',
      kind: 'columnRoles',
      label: 'What should count as a change?',
      keyLabel: 'How should rows be matched?',
    },
    checkbox('trim', 'Ignore surrounding spaces'),
    checkbox('fold', 'Ignore capitalization'),
  ],
  indexes: { before: 'fields', after: 'fields' },
  outputs: { tables: { Changes: {}, 'Needs Review': {} } },
  steps: ['Comparing records', 'Saving results'],
  tests: [
    () => {
      if (compareKeys({ v0: '001' }, { v0: '1' }, 1) >= 0) throw Error('Keys must retain leading zeros')
    },
  ],
  summary: (p) =>
    'Matched by ' +
    p.fields
      .filter((f) => f.role === 'Key')
      .map((f) => f.left)
      .join(' + '),
  async run(ctx) {
    const { fields, trim, fold } = ctx.params
    const keys = fields.filter((f) => f.role === 'Key')
    const selected = [...keys, ...fields.filter((f) => ['Context', 'Compare'].includes(f.role))]
    const n = keys.length
    const compared = selected.flatMap((f, i) => (f.role === 'Compare' ? [i] : []))
    if (!n || !compared.length) throw Error('Select a key and at least one comparison column.')
    const names = selected.map((f) => f.left)
    const reserved = new Set(names.map((x) => x.toLowerCase()))
    const label = (s) => {
      while (reserved.has(s.toLowerCase())) s = '_' + s
      return s
    }
    const counts = { Changed: 0, Added: 0, Removed: 0, Unchanged: 0 }
    const changes = ctx.output('Changes', {
      columns: [label('Change'), ...names, label('Changed columns')],
      groups: {
        keys: n,
        context: selected.flatMap((f, i) => (f.role === 'Context' ? [i + 1] : [])),
        categories: ['Changed', 'Added', 'Removed'],
        breakdown: 'What changed where',
      },
    })
    const review = ctx.output('Needs Review', {
      columns: [label('Source'), label('Record'), label('Reason'), ...names],
    })
    const sides = ['Before', 'After']
    const sources = [ctx.src.before, ctx.src.after]
    const totals = sources.map((s) => s.rowCount)
    const rejected = [0, 0]
    const values = (r) => names.map((_, i) => r['v' + i])
    function normalize(v) {
      if (trim) v = v.trim()
      return fold ? v.toLowerCase() : v
    }
    // Two ordered cursors with one row of lookahead, even for enormous duplicate groups.
    const streams = sources.map((s, i) => {
      const cols = selected.map((f, j) => s.field(i ? f.right : f.left) + ' AS v' + j)
      return ctx.rows(
        'SELECT rid,' +
          cols.join(',') +
          ' FROM ' +
          s.table +
          ' ORDER BY ' +
          keys.map((f) => s.field(i ? f.right : f.left)).join(',') +
          ',rid',
      )
    })
    const head = [],
      next = []
    let read = 0
    async function advance(i) {
      head[i] = next[i]
      next[i] = (await streams[i].next()).value
      if (next[i] && ++read % 10000 === 0) ctx.progress(read / (totals[0] + totals[1]))
    }
    const same = (row, key) => row && compareKeys(row, key, n) === 0
    ctx.step(0)
    try {
      for (let i = 0; i < 2; i++) {
        await advance(i)
        await advance(i)
      }
      while (head[0] || head[1]) {
        const [a, b] = head
        const order = !a ? 1 : !b ? -1 : compareKeys(a, b, n)
        const key = order <= 0 ? a : b
        const blank = keys.some((_, i) => !key['v' + i].trim())
        if (blank || same(next[0], key) || same(next[1], key)) {
          for (let i = 0; i < 2; i++) {
            while (same(head[i], key)) {
              rejected[i]++
              await review.row([
                sides[i],
                head[i].rid,
                blank ? 'Blank key' : 'Duplicate key',
                ...values(head[i]),
              ])
              await advance(i)
            }
          }
          continue
        }
        if (order) {
          const kind = order < 0 ? 'Removed' : 'Added'
          counts[kind]++
          await changes.group(kind, [], [[kind, ...values(key), '']])
        } else {
          const diff = compared.filter((i) => normalize(a['v' + i]) !== normalize(b['v' + i]))
          if (diff.length) {
            counts.Changed++
            const list = diff.map((i) => names[i]).join(', ')
            await changes.group(
              'Changed',
              diff.map((i) => i + 1),
              [
                ['Before', ...values(a), list],
                ['After', ...values(b), list],
              ],
            )
          } else counts.Unchanged++
        }
        if (order <= 0) await advance(0)
        if (order >= 0) await advance(1)
      }
    } finally {
      for (const s of streams) await s.return()
    }
    ctx.step(1)
    for (const [label, count] of Object.entries(counts)) ctx.kpi(label, count)
    ctx.kpi('Rows in review', review.rows)
    for (let i = 0; i < 2; i++) {
      const kind = i ? 'Added' : 'Removed'
      ctx.reconcile(sides[i], totals[i], {
        Changed: counts.Changed,
        [kind]: counts[kind],
        Unchanged: counts.Unchanged,
        'In review': rejected[i],
      })
    }
  },
})
