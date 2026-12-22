import { openDB } from 'idb'
const store = openDB('workspace', 1, {
  upgrade(db) {
    db.createObjectStore('state')
  },
})
export async function read(cleanup = false) {
  const db = await store
  // Read one consistent snapshot, even when another tab is saving a run.
  const records = db.transaction('state').store
  const keys = await records.getAllKeys()
  if (!keys.length) {
    const state = { sheets: [], modules: {}, runs: [] }
    await save(state)
    return state
  }
  const state = keys.includes('workspace')
    ? await records.get('workspace')
    : Object.fromEntries(await Promise.all(keys.map(async (key) => [key, await records.get(key)])))
  if (keys.includes('workspace')) await save(state)
  // On exclusive startup reclaim abandoned staging databases from cancelled jobs.
  if (cleanup && state) {
    const keep = new Set(
      [
        ...(state.csvComparison || []).flatMap((entry) => entry.tables.filter(Boolean)),
        ...(state.scratch || []).flatMap((entry) => entry.tables),
        ...Object.values(state.workflowTables || {}).flatMap(Object.values),
        ...state.sheets,
        ...(state.books || []),
        ...state.runs.flatMap((r) => r.outputs),
      ].map((s) => s.id),
    )
    const root = await navigator.storage.getDirectory()
    const tables = await root.getDirectoryHandle('tables', { create: true })
    for await (const id of tables.keys())
      if (/^[a-f0-9-]{36}$/.test(id) && !keep.has(id)) await tables.removeEntry(id, { recursive: true })
  }
  return state
}
export async function readRuns() {
  return (await store).get('state', 'runs')
}

// Apply just the changed workflows to the latest saved settings.
const perWorkflow = new Set([
  'catalog',
  'modules',
  'workflowSetup',
  'workflowDrafts',
  'workflowTables',
  'bindings',
  'workflowIcons',
])
// Keep source sheets, installed user workflows and past runs (including their code snapshots).
export function retireComparison(state) {
  const next = { ...state }
  for (const key of perWorkflow) {
    if (!Object.hasOwn(state[key] || {}, '@compare')) continue
    next[key] = { ...state[key] }
    delete next[key]['@compare']
  }
  for (const key of ['pins', 'installed']) {
    if (state[key]?.includes('@compare')) next[key] = state[key].filter((file) => file !== '@compare')
  }
  return next
}

async function mergeWorkflows(records, key, before = {}, after = {}) {
  const latest = (await records.get(key)) || {}
  for (const file of Object.keys(before)) if (!Object.hasOwn(after, file)) delete latest[file]
  for (const [file, value] of Object.entries(after)) if (value !== before[file]) latest[file] = value
  await records.put(latest, key)
}

// A filter keystroke should not serialize every stored module and past run.
export async function save(state, previous) {
  const db = await store
  const tx = db.transaction('state', 'readwrite')
  if (!previous) tx.store.clear()
  for (const [key, value] of Object.entries(state)) {
    if (previous && previous[key] === value) continue
    if (previous && perWorkflow.has(key)) await mergeWorkflows(tx.store, key, previous[key], value)
    else tx.store.put(value, key)
  }
  await tx.done
}

// One read/write transaction serializes simultaneous completions across tabs.
export async function appendRun(result, setup) {
  const db = await store
  const tx = db.transaction('state', 'readwrite')
  const runs = [result, ...(await tx.store.get('runs'))]
  tx.store.put(runs, 'runs')
  if (setup) await mergeWorkflows(tx.store, 'workflowSetup', {}, { [result.file]: setup })
  await tx.done
  return runs
}

let queue = Promise.resolve(),
  cancel,
  viewer
export function stop() {
  cancel?.()
}
// File imports write only to a new, unpublished database. Give them their own
// cancellation handles and leave the foreground queue free for other tables.
export function job(request, onProgress, signal) {
  const independent =
    !!signal &&
    request.target &&
    ((request.action === 'import' && (request.file || request.rows)) ||
      (request.action === 'scratch' && request.op === 'file' && request.file))
  const heavy = [
    'snapshot',
    'scratch',
    'import',
    'copy',
    'join',
    'preview',
    'workflow',
    'validate',
    'export',
  ].includes(request.action)
  const ids = [
    request.sheet?.id,
    ...Object.values(request.tables || {}).map((s) => s.id),
    ...(request.inputs || []).map((s) => s.id),
  ]
    .filter(Boolean)
    .sort()
  function launch() {
    signal?.throwIfAborted()
    if (!heavy && viewer && viewer.dataset !== request.sheet.id) {
      viewer.terminate()
      viewer = null
    }
    if (!heavy) viewer ??= new Worker(new URL('./engine.worker.js', import.meta.url), { type: 'module' })
    const worker = heavy
      ? new Worker(new URL('./engine.worker.js', import.meta.url), { type: 'module' })
      : viewer
    if (!heavy) viewer.dataset = request.sheet.id
    const staging = request.action === 'snapshot' ? [request.target] : []
    // SQLite executes synchronously. A shared flag is visible during a query
    // even while the viewer cannot process another message.
    const interrupt =
      signal && request.action === 'values' && request.search?.length && globalThis.crossOriginIsolated
        ? new Int32Array(new SharedArrayBuffer(4))
        : null
    let abort
    return new Promise((resolve, reject) => {
      abort = () => (interrupt ? Atomics.store(interrupt, 0, 1) : reject(signal.reason))
      if (heavy || interrupt) signal?.addEventListener('abort', abort, { once: true })
      if (heavy && !independent) cancel = () => reject(Error('Cancelled'))
      worker.onmessage = ({ data }) => {
        if (data.staging) return staging.push(data.staging)
        if (data.progress) return onProgress?.(data.progress, data.count, data.preview)
        if (interrupt && signal.aborted) reject(signal.reason)
        else if (data.error) reject(Error(data.error))
        else resolve(data.result)
      }
      worker.onerror = (e) => {
        if (!heavy) viewer = null
        reject(Error(e.message || 'Worker stopped'))
      }
      worker.postMessage(interrupt ? { ...request, interrupt } : request)
    })
      .finally(() => {
        signal?.removeEventListener('abort', abort)
        worker.onmessage = worker.onerror = null
        if (heavy) {
          if (!independent) cancel = null
          worker.terminate()
        } else if (request.action === 'remove' || !viewer) {
          worker.terminate()
          viewer = null
        }
      })
      .catch(async (error) => {
        // A terminated worker can briefly retain its file locks. Startup also reclaims abandoned files.
        if (staging.length) {
          try {
            const tables = await (await navigator.storage.getDirectory()).getDirectoryHandle('tables')
            for (const id of staging)
              if (/^[a-f0-9-]{36}$/.test(id))
                await tables.removeEntry(id, { recursive: true }).catch(() => {})
          } catch {}
        }
        throw error
      })
  }
  // Web Locks cancel queued lookups. A running viewer must retain its locks until
  // SQLite closes the connection and the shared worker can accept another job.
  const pending =
    independent || (['values', 'separator'].includes(request.action) && signal) ? { signal } : {}
  function lock(keys) {
    return keys.length
      ? navigator.locks.request('db-' + keys[0], pending, () => lock(keys.slice(1)))
      : launch()
  }
  const task = () =>
    navigator.locks.request('maintenance', { mode: 'shared', ...pending }, () =>
      lock([...new Set([...ids, ...(heavy ? [] : ['viewer'])])]),
    )
  if (!heavy || independent) return task()
  const next = queue.then(task)
  queue = next.catch(() => {})
  return next
}
