// Only install code you trust. It runs locally and may affect other workspace data.
import { defineWorkflow, text } from 'darttables'
export function clean(value: string) {
  return value.trim().toUpperCase()
}
export default defineWorkflow({
  api: 2,
  id: 'reading',
  name: 'Find readings',
  tests: [
    () => {
      if (clean(' abc ') !== 'ABC') throw Error('Unexpected capitalization')
    },
  ],
  sources: {
    stations: { label: 'Stations', columns: ['station', 'reading'], keys: { station: ['station'] } },
  },
  inputs: [text('name', 'Station', { default: 'Hill' })],
  outputs: { tables: { Readings: { columns: ['Station', 'Value'] } } },
  async run(ctx) {
    const s = ctx.src.stations
    const out = ctx.output('Readings')
    for await (const row of ctx.rows(
      `SELECT ${s.field('reading')} AS value FROM ${s.table} WHERE ${s.key('station')}=? ORDER BY rid`,
      s.norm(ctx.params.name),
    )) {
      await out.row([clean(ctx.params.name), row.value])
    }
    ctx.kpi('Found', out.rows)
  },
})
