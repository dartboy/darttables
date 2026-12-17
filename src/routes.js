import { runFile } from './workflowState.js'

const pages = [
  'Workbook',
  'Scratchpad',
  'Sources',
  'Custom Workflows',
  'History',
  'Closed sheets',
  'Compare CSVs',
  'Compare lists',
  'Drop duplicates',
  'Storage',
  'Settings',
  'About',
]
const slug = (page) => page.toLowerCase().replaceAll(' ', '-')
export const runId = (run) => run.id ?? String(run.created)

export function routeHash({ page, active, index, entry, tab = 'Run', run, output }) {
  if (page === 'Scratchpad')
    return '#/scratchpad' + (tab === 'History' ? '/history' : entry ? '/' + encodeURIComponent(entry) : '')
  const parts = pages.includes(page) ? [slug(page)] : ['workflows', page, slug(tab)]
  if (page === 'Workbook' && active)
    return index == null
      ? '#/tables/' + encodeURIComponent(active)
      : '#/books/' + encodeURIComponent(active) + '/sheets/' + index
  if (run) {
    if (page !== 'History') parts.push('runs')
    parts.push(runId(run))
    if (output) parts.push('outputs', output.id)
  }
  return '#/' + parts.map(encodeURIComponent).join('/')
}

export function documentRoute(state, active = state.active, index) {
  const book = state.books?.find((b) => b.id === active)
  const item = book || state.sheets.find((s) => s.id === active)
  if (!item) return { page: 'Workbook' }
  if (item.closed) return { page: item.source && !book ? 'Sources' : 'Closed sheets' }
  if (book && (!Number.isInteger(index) || !book.sheets[index] || book.sheets[index].hidden))
    index = book.first
  return { page: 'Workbook', active, index: book ? index : undefined }
}

export function resolveRoute(hash, state) {
  let parts
  try {
    parts = hash.replace(/^#\//, '').split('/').map(decodeURIComponent)
  } catch {
    return documentRoute(state)
  }
  const [kind, id, section, n] = parts
  if (kind === 'workflows' && id === '@compare') return { page: 'Compare CSVs' }
  if (kind === 'scratchpad')
    return { page: 'Scratchpad', ...(id === 'history' ? { tab: 'History' } : id ? { entry: id } : {}) }
  if (kind === 'tables' && parts.length === 2 && state.sheets.some((s) => s.id === id))
    return documentRoute(state, id)
  if (kind === 'books' && section === 'sheets' && parts.length === 4 && state.books?.some((b) => b.id === id))
    return documentRoute(state, id, /^\d+$/.test(n) ? Number(n) : undefined)
  const page = pages.find((p) => slug(p) === kind)
  if (page === 'Workbook' && parts.length === 1) return { page }
  if (page && page !== 'History' && parts.length === 1) return { page }
  let route, tail
  if (page === 'History') {
    route = { page }
    tail = parts.slice(1)
  } else if (
    kind === 'workflows' &&
    Object.hasOwn(state.catalog || {}, id) &&
    state.catalog[id]?.name &&
    !state.catalog[id].error
  ) {
    const tab = ['Run', 'History', 'Sources'].find((t) => slug(t) === section) || 'Run'
    route = { page: id, tab }
    if (tab !== 'Run' || n !== 'runs') return route
    tail = parts.slice(4)
  } else return documentRoute(state)
  const run = state.runs.find((r) => runId(r) === tail[0] && (page === 'History' || runFile(r) === id))
  if (!run) return route
  const output = tail[1] === 'outputs' ? run.outputs.find((o) => o.id === tail[2]) : undefined
  return { ...route, run, output }
}
