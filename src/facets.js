import { distinctQuery, field, view } from './data.js'
import { isFlags, searchTest } from './filters.js'

// Retained by the viewer worker. Charge for strings and per-row overhead.
const pages = new Map()
let bytes = 0
function remember(key, rows, context, needle) {
  const cost = 2 * key.length + rows.reduce((n, [v]) => n + 96 + 2 * (v?.length || 0), 0)
  if (cost > 1024 * 1024) return
  bytes += cost - (pages.get(key)?.cost || 0)
  pages.delete(key)
  pages.set(key, { rows, cost, context, needle })
  while (bytes > 4 * 1024 * 1024 || pages.size > 64) {
    const oldest = pages.keys().next().value
    bytes -= pages.get(oldest).cost
    pages.delete(oldest)
  }
}

// Called inside the same transaction as the data change, including undo/redo.
// user_version survives connection changes and is shared by all tabs.
export function invalidateFacets(query, run) {
  const [[revision]] = query('PRAGMA user_version')
  run('PRAGMA user_version=' + ((revision + 1) & 0x7fffffff))
  run('DROP TABLE IF EXISTS filter_counts')
}

function saveCounts(run, name, rows) {
  const data = JSON.stringify(rows)
  if (data.length > 65536) return
  try {
    run('CREATE TABLE IF NOT EXISTS filter_counts(col TEXT PRIMARY KEY,data TEXT)')
    run('INSERT OR IGNORE INTO filter_counts SELECT ?,? WHERE (SELECT count(*) FROM filter_counts)<32', [
      name,
      data,
    ])
  } catch (error) {
    console.warn('Filter counts skipped', error)
  }
}

// Piggyback on the CSV pass for a bounded number of small domains. Stop
// tracking a column immediately when its values grow too numerous or large.
export function importCounts(width) {
  const candidates = Array.from({ length: Math.min(width, 8) }, (_, col) => ({ col, counts: new Map() }))
  return {
    add(row) {
      for (let i = candidates.length - 1; i >= 0; i--) {
        const { col, counts } = candidates[i]
        const v = row[col]
        if (v.length > 128 || v.includes('\0')) {
          candidates.splice(i, 1)
          continue
        }
        counts.set(v, (counts.get(v) || 0) + 1)
        if (counts.size > 200) candidates.splice(i, 1)
      }
    },
    save(query, run) {
      for (const { col, counts } of candidates) {
        // Use SQLite binary order, including supplementary Unicode characters.
        const rows = query(
          "SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?) ORDER BY 1",
          [JSON.stringify([...counts])],
        )
        saveCounts(run, field(col), rows)
      }
    },
  }
}

async function prepareIndex(sheet, name, query, run) {
  // Sample before committing storage. Small domains are better served by counts.
  if (query("SELECT 1 FROM sqlite_schema WHERE type='index' AND name GLOB 'filter_idx_c*'").length >= 2)
    return
  const [[distinct, width]] = query(
    `SELECT count(DISTINCT v),avg(length(cast(v AS blob))) FROM (SELECT ${name} AS v FROM rows LIMIT 512)`,
  )
  if (distinct < 256) return
  const estimate = sheet.count * (width + 20) * 1.3
  if (estimate > 384 * 1024 ** 2) return
  const { quota, usage } = await navigator.storage.estimate()
  if (!(quota - usage > estimate * 3)) return
  const [[size]] = query('PRAGMA page_size')
  const [[count]] = query('PRAGMA page_count')
  const [[max]] = query('PRAGMA max_page_count')
  try {
    run('PRAGMA max_page_count=' + Math.min(max, count + Math.ceil(estimate / size)))
    run(`CREATE INDEX filter_idx_${name} ON rows(${name})`)
  } finally {
    run('PRAGMA max_page_count=' + max)
  }
}

export async function facetValues(m, query, run, register) {
  const { sheet, column, search, limit, after } = m
  const [[revision]] = query('PRAGMA user_version')
  const name = field(column, sheet)
  const context = JSON.stringify([
    sheet.id,
    revision,
    name,
    sheet.columns,
    sheet.columnOrder,
    sheet.filter,
    sheet.comparisonRows,
    sheet.columnFilters,
    sheet.tableFilter,
    sheet.flags,
    sheet.repeated,
    sheet.output,
    sheet.related,
  ])
  const key = JSON.stringify([context, search, after, limit])
  const page = pages.get(key)
  if (page) return page.rows
  // Only complete, first-page contains results are supersets of a refinement.
  // Compare folded strings because appending text can change Unicode casing.
  const needle = typeof search === 'string' ? search.toLowerCase() : null
  if (needle && after == null) {
    for (const entry of pages.values()) {
      if (entry.context !== context || !needle.startsWith(entry.needle)) continue
      const matches = entry.rows.filter(([v]) => (v ?? '').toLowerCase().includes(needle))
      return limit == null ? matches : matches.slice(0, limit)
    }
  }
  const selected = sheet.columnFilters?.[column]?.values || []
  const dictionary = sheet.count >= 50000 && !isFlags(sheet, column) && !view(sheet, column).where
  let all = pages.get(context)?.rows
  if (!all && dictionary && query("SELECT 1 FROM sqlite_schema WHERE name='filter_counts'").length) {
    const [saved] = query('SELECT data FROM filter_counts WHERE col=?', [name])
    if (saved) {
      const stored = JSON.parse(saved[0])
      const available = new Set(stored.map(([value]) => value))
      // An edit may have removed a selected value. Let SQL merge missing choices.
      if (selected.every((value) => available.has(value))) {
        all = stored
        remember(context, all)
      }
    }
  }
  if (all && after == null) {
    const accept = searchTest(search)
    const matches = search.length ? all.filter(([v]) => accept(v ?? '')) : all
    return limit == null ? matches : matches.slice(0, limit)
  }
  if (
    dictionary &&
    after == null &&
    !search.length &&
    limit &&
    !query('SELECT 1 FROM sqlite_schema WHERE name=?', ['filter_idx_' + name]).length
  ) {
    try {
      await prepareIndex(sheet, name, query, run)
    } catch (error) {
      console.warn('Filter index skipped', error)
    }
  }
  const { sql, args, checks } = distinctQuery(sheet, column, search, limit, after)
  register(checks)
  const rows = query(sql, args)
  if (!search.length && after == null && (limit == null || rows.length < limit) && rows.length <= 2048) {
    remember(context, rows)
    if (dictionary && !selected.length) saveCounts(run, name, rows)
  } else if (needle && after == null && (limit == null || rows.length < limit) && rows.length <= 2048) {
    remember(key, rows, context, needle)
  } else if (limit) remember(key, rows)
  return rows
}
