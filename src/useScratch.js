import { useState, useRef, useEffect } from 'react'
import { job } from './jobs.js'
import { useEditHistory } from './useEditHistory.js'
import { letter } from './book/core.js'
import { forgetSheet } from './Grid.jsx'

const emptyPair = [{ id: 'comparison', tables: [null, null] }]
const ownsPaste = (node) =>
  node?.isContentEditable ||
  node?.closest?.(
    'input:not([type=checkbox],[type=radio],[type=button]),textarea,select,[role=textbox],[role=dialog],dialog',
  )

export function readPaste(e) {
  if (
    e.defaultPrevented ||
    ownsPaste(document.activeElement) ||
    ownsPaste(e.target) ||
    document.querySelector('dialog[open],[role=dialog][aria-modal=true]') ||
    (e.clipboardData?.files.length && !e.clipboardData.types.includes('text/html'))
  )
    return
  const text = e.clipboardData?.getData('text/plain')
  if (!text?.trim()) return
  e.preventDefault()
  return text
}

const ids = (entries) => new Set(entries.flatMap((e) => e.tables.filter(Boolean).map((t) => t.id)))
const remove = (id) => {
  forgetSheet(id)
  // Exclusive startup cleanup retries interrupted removals.
  return job({ action: 'remove', sheet: { id } }).catch(() => {})
}
function updateFlags(old, next) {
  if (!old) return next
  const flag = old.columns.indexOf('Flag')
  const choices = old.columnFilters?.[flag]
  const remap = (v) => next.flags[old.flags.indexOf(v)] ?? v
  const columnFilters = { ...old.columnFilters }
  if (choices) columnFilters[flag] = { ...choices, values: choices.values.map(remap) }
  return { ...old, ...next, columns: old.columns, columnFilters }
}

export function useScratch(
  { saveScratch, update, route, navigate, perform, fail, busy, add, state },
  comparing = false,
) {
  const page = comparing ? 'Compare CSVs' : 'Scratchpad'
  const key = comparing ? 'csvComparison' : 'scratch'
  const history = state[key] || (comparing ? emptyPair : [])
  const [preview, setPreview] = useState(null)
  const entries = useRef(history)
  const [trail, setTrail] = useState({ past: [], future: [] })
  const [notice, notify] = useState('')
  const lock = useRef(false)
  const active = route.page === page && route.tab !== 'History'
  const entry = !comparing && route.entry ? history.find((e) => e.id === route.entry) : history[0]
  const session = active && !!entry && entry.id === trail.id
  // Pin the sidebar's generic route to the current entry before the next paste.
  useEffect(() => {
    if (!comparing && active && !route.entry && entry) navigate({ page, entry: entry.id }, true)
  }, [active, route.entry, entry?.id])
  const undo = session && (trail.past.length || trail.origin)
  const redo = session && trail.future.length
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => notify(''), 6500)
    return () => clearTimeout(timer)
  }, [notice, entry?.id])
  const retained = useRef(ids(history))
  useEffect(() => {
    const keep = ids([...history, ...trail.past, ...trail.future, ...(trail.evicted ? [trail.evicted] : [])])
    for (const id of retained.current) if (!keep.has(id)) remove(id)
    retained.current = keep
  }, [history, trail])

  async function run(label, fn) {
    if (lock.current || busy) return fail('Wait for the current operation to finish.')
    lock.current = true
    const staged = new Set()
    const build = async (request) => {
      const target = crypto.randomUUID()
      staged.add(target)
      return job({ action: 'scratch', target, ...request }, (_, count, data) => {
        if (data) setPreview({ ...data, index: request.index })
      })
    }
    try {
      return await perform(label, () => fn(build))
    } finally {
      const keep = ids(entries.current)
      for (const id of staged) if (!keep.has(id)) remove(id)
      setPreview(null)
      lock.current = false
    }
  }
  async function publish(next) {
    await saveScratch(key, next)
    entries.current = next
  }
  function paste(load, name) {
    const origin = route.page === page && active && entry ? { page, entry: entry.id } : route
    return run('Pasting', async (build) => {
      const table = await build({ op: 'paste', text: await load(), name })
      const item = { id: crypto.randomUUID(), created: Date.now(), tables: [table] }
      const previous = entries.current
      await publish([item, ...previous.slice(0, 19)])
      setTrail({ id: item.id, past: [], future: [], origin, evicted: previous[19] })
      navigate({ page, entry: item.id })
      notify(
        'Pasted ' +
          table.count.toLocaleString() +
          (table.columns.length === 1 ? ' value' : ' row') +
          (table.count === 1 ? '' : 's'),
      )
    })
  }
  // The URL can change just before a previous job finishes. Consume paste events in
  // order once React has committed the destination and the worker is available.
  const [pending, queue] = useState([])
  useEffect(() => {
    if (!pending.length || busy || lock.current) return
    queue((items) => items.slice(1))
    paste(() => pending[0])
  }, [pending, busy])
  useEffect(() => {
    if (comparing || route.page === 'Compare CSVs') return
    function handle(e) {
      const text = readPaste(e)
      if (!text) return
      queue((items) => [...items, text])
    }
    window.addEventListener('paste', handle)
    return () => window.removeEventListener('paste', handle)
  }, [route.page])
  function change(index, patch) {
    if (lock.current) return
    const next = entries.current.map((e) =>
      e.id === entry.id
        ? { ...e, tables: e.tables.map((s, i) => (i === index ? { ...s, ...patch } : s)) }
        : e,
    )
    entries.current = next
    update({ [key]: next })
  }
  function replace(item) {
    return publish(entries.current.map((e) => (e.id === item.id ? item : e)))
  }
  function modify(index, op, params = {}) {
    if (op === 'close' && entry.tables.length === 1) {
      notify('')
      navigate({ page, entry: 'empty' })
      return
    }
    return run(op === 'file' ? 'Opening file' : 'Updating ' + page, async (build) => {
      // A close can immediately follow the save triggered by leaving the editor.
      const current = entries.current.find((item) => item.id === entry.id)
      const tables = current.tables.slice()
      if (op === 'close' && comparing) tables[index] = null
      else if (op === 'close') {
        const keep = { ...tables[1 - index] }
        if (keep.matchColumn != null) keep.matchColumn = 0
        if (!index && !keep.custom) keep.name = keep.columns.length > 1 ? 'Pasted table 1' : 'Pasted list 1'
        tables.splice(0, tables.length, keep)
      } else {
        const old = tables[index]
        const next =
          op === 'metadata'
            ? { ...old, ...params }
            : await build({ op, index, inputs: op === 'paste' || op === 'file' ? [] : [old], ...params })
        if (next.choices) return next
        tables[index] = next
        if (params.promoteFirst) tables[0] = await build({ op: 'header', inputs: [tables[0]] })
        if (tables.length === 3 || (op === 'paste' && !params.table && index === 1)) {
          const result = await build({ op: 'compare', inputs: tables.slice(0, 2) })
          tables[2] = updateFlags(tables[2], result)
        }
      }
      await replace({ ...current, tables })
      setTrail((previous) => {
        const same = previous.id === current.id
        return {
          ...(same && previous.past.length < 10 ? previous : {}),
          id: current.id,
          past: [...(same ? previous.past : []), current].slice(-10),
          future: [],
        }
      })
      notify(
        op === 'deduplicate'
          ? (entry.tables[index].count - tables[index].count).toLocaleString() + ' rows removed'
          : '',
      )
      return true
    })
  }
  function step(action) {
    const back = action === 'undo'
    if (back ? !undo : !redo) return
    return run('Restoring ' + page, async () => {
      const from = back ? 'past' : 'future',
        to = back ? 'future' : 'past'
      if (trail[from].length) {
        const previous = trail[from].at(-1)
        await replace(previous)
        setTrail({ ...trail, [from]: trail[from].slice(0, -1), [to]: [...trail[to], entry] })
      } else {
        const next = entries.current.filter((e) => e.id !== entry.id)
        if (trail.evicted) next.push(trail.evicted)
        await publish(next)
        setTrail({ past: [], future: [] })
        navigate(trail.origin, true)
      }
      notify('')
    })
  }
  useEditHistory(!!session, step)
  function discard(id) {
    if (!id && !confirm('Permanently clear Scratchpad history? Workbook copies will be kept.')) return
    return run('Removing Scratchpad data', async () => {
      await publish(id ? entries.current.filter((e) => e.id !== id) : [])
      setTrail({ past: [], future: [] })
      notify('')
      if (active) navigate({ page }, true)
    })
  }
  function workbook(sheet) {
    return run('Opening in Workbook', async () => {
      const id = crypto.randomUUID()
      const base = sheet.name
      let name = base,
        n = 2
      while (state.sheets.some((s) => s.name === name)) name = base + ' (' + n++ + ')'
      const { filter, columnFilters, tableFilter, sort, numericSort, desc, repeated } = sheet
      try {
        const meta = await job({ action: 'copy', inputs: [sheet], target: id })
        add({ id, name, ...meta, filter, columnFilters, tableFilter, sort, numericSort, desc, repeated })
      } catch (e) {
        remove(id)
        throw e
      }
    })
  }
  return {
    preview,
    history,
    savedTables: state.sheets.filter((sheet) => !sheet.source),
    entry,
    route,
    navigate,
    origin: trail.origin,
    notice: session ? notice : '',
    undo: !!undo,
    redo: !!redo,
    step,
    discard,
    workbook,
    paste,
    change,
    modify,
    fail,
    perform,
    busy,
    makeList: (load, name, i) => paste(load, name === letter(i + 1) ? undefined : name),
  }
}
