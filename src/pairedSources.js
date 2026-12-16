import { job } from './jobs.js'
import { hasFilters } from './filters.js'

export async function snapshot(sheet) {
  if (sheet.source && !hasFilters(sheet)) return sheet
  const id = crypto.randomUUID()
  const { filter, columnFilters, tableFilter, repeated } = sheet
  const scope = hasFilters(sheet) ? { filter, columnFilters, tableFilter, repeated } : undefined
  const meta = await job({ action: 'snapshot', inputs: [sheet], sheet, target: id })
  return {
    ...meta,
    bytes: sheet.bytes,
    id,
    scope,
    source: true,
    closed: true,
    imported: Date.now(),
    name: sheet.name + (scope ? ' · filtered' : ' · snapshot'),
  }
}
