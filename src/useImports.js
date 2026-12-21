import { useRef, useState } from 'react'
import { client } from './book/client.js'
import { job } from './jobs.js'
import { csvPreview } from './Preview.jsx'
import { sourceChange } from './workflowState.js'

// The selected preview is local until its database is complete. Never store an
// unfinished table as the workspace's active document.
export function useImports({ page, navigation, update, openDocument, fail, keepBook }) {
  const [tasks, setTasks] = useState([])
  const selected = useRef(null)
  const [handoff, setHandoff] = useState(null)
  const [focus, setFocus] = useState(null)
  function select(id) {
    const choice = { id, version: navigation.current }
    selected.current = choice
    setFocus(choice)
  }
  const watching = (id) => selected.current?.id === id && selected.current.version === navigation.current
  const opening =
    page === 'Workbook' && focus?.version === navigation.current
      ? tasks.find((t) => t.id === focus.id)?.preview
      : null
  function remove(id) {
    setTasks((all) => all.filter((t) => t.id !== id))
  }
  async function importFiles(files, source = false, assignment) {
    // Stop following the batch if the user navigates or selects a different
    // pending import. Later files still publish into the workbook.
    let version = navigation.current
    let previous
    for (const file of files) {
      const id = crypto.randomUUID()
      const controller = new AbortController()
      const { signal } = controller
      const cancel = () => controller.abort()
      const spreadsheet = /\.(xlsx|ods)$/i.test(file.name)
      const show = page === 'Workbook' && !source && !assignment
      if (
        (show || (spreadsheet && page === 'Sources')) &&
        version === navigation.current &&
        (!previous || selected.current?.id === previous)
      )
        select(id)
      previous = id
      const task = { id, file, assignment, source, cancel, count: 0 }
      setTasks((all) => [...all, task])
      function patch(values) {
        setTasks((all) => all.map((t) => (t.id === id ? { ...t, ...values } : t)))
      }
      let sample,
        api,
        started = false,
        committed = false
      try {
        if (!/\.(csv|tsv|xlsx|ods)$/i.test(file.name)) throw Error('Choose CSV, TSV, XLSX or ODS files.')
        await navigator.storage.persist()
        const { usage, quota } = await navigator.storage.estimate()
        signal.throwIfAborted()
        if (quota - usage < file.size) throw Error('Insufficient local storage')
        started = true
        if (spreadsheet) {
          api = client()
          const format = file.name.split('.').pop().toLowerCase()
          const abort = () => api.close()
          signal.addEventListener('abort', abort, { once: true })
          const meta = await api.request('open', { file, id, format })
          signal.removeEventListener('abort', abort)
          signal.throwIfAborted()
          const book = { ...meta, id, name: file.name, format, source }
          update((s) => ({ books: [...(s.books || []), book], active: s.active ?? id }))
          committed = true
          api.newSource = source
          keepBook(book, api, watching(id))
        } else {
          const preview = show && /\.csv$/i.test(file.name)
          const meta = await job(
            { action: 'import', target: id, file, preview },
            (_, count, data) => {
              if (data) sample = csvPreview(id, file, data)
              if (sample) sample = { ...sample, count: count ?? sample.count }
              patch({ count: count ?? sample?.count ?? 0, preview: sample })
            },
            signal,
          )
          signal.throwIfAborted()
          const imported = {
            ...meta,
            bytes: file.size,
            id,
            name: file.name,
            source,
            closed: source,
            imported: Date.now(),
          }
          update((s) =>
            assignment
              ? sourceChange(s, imported, assignment)
              : { sheets: [...s.sheets, imported], active: s.active ?? (source ? undefined : id) },
          )
          committed = true
          if (sample && watching(id)) setHandoff(sample)
        }
        if (watching(id)) {
          openDocument(id)
          version = navigation.current
        }
        remove(id)
      } catch (e) {
        if (started && !committed) {
          api?.close()
          if (spreadsheet) {
            await navigator.storage
              .getDirectory()
              .then((root) => root.getDirectoryHandle('tables'))
              .then((t) => t.removeEntry(id, { recursive: true }))
              .catch(() => {})
          } else await job({ action: 'remove', sheet: { id } }).catch(() => {})
        }
        if (!signal.aborted && sample) {
          patch({ preview: { ...sample, error: e.message }, error: e.message, cancel: null })
        } else {
          remove(id)
          if (!signal.aborted) fail(file.name + ' · ' + e.message)
        }
      }
    }
  }
  return { tasks, importFiles, opening, select, remove, handoff, setHandoff }
}
