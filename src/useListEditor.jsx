import React, { useEffect, useRef, useState, useLayoutEffect } from 'react'
import { job } from './jobs.js'

// Read the original data across every page, independently of the current view.
function useListText(sheet) {
  const [cache, setCache] = useState()
  const id = sheet?.id
  useEffect(() => {
    if (!id) return
    let live = true
    job({ action: 'column', sheet: { id, columns: sheet.columns }, column: 0 })
      .then((value) => {
        if (live) setCache({ id, text: sheet.count ? value.replace(/\r\n/g, '\n') + '\n' : '' })
      })
      .catch((error) => {
        if (live) setCache({ id, error })
      })
    return () => {
      live = false
    }
  }, [id])
  return cache?.id === id ? cache : undefined
}

function ListEditor({ index, text, update, finish, cancel, error }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const node = ref.current
    node.focus({ preventScroll: true })
    node.setSelectionRange(node.value.length, node.value.length)
    node.scrollTop = node.scrollHeight
  }, [index])
  return (
    <textarea
      ref={ref}
      className="list-editor"
      aria-label={index ? 'Edit second list' : 'Edit first list'}
      value={text}
      spellCheck={false}
      aria-invalid={!!error}
      onChange={(e) => update(e.target.value)}
      onBlur={() => finish()}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          cancel()
        }
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          finish()
        }
      }}
    />
  )
}

export function useListEditor(api, enabled) {
  const tables = api.entry.tables
  const left = useListText(enabled && tables[0])
  const right = useListText(enabled && tables[1])
  const [draft, setDraft] = useState(null)
  const [preview, show] = useState(null)
  const saving = useRef(false)
  const worker = useRef()
  const index = draft?.index
  const original = index ? left?.text : right?.text
  const changed = draft && draft.text !== draft.initial

  // Keep just the latest pending keystroke while a large list is being compared.
  useEffect(() => {
    if (index == null || original == null) return
    const instance = new Worker(new URL('./listPreview.worker.js', import.meta.url), { type: 'module' })
    let running = false,
      pending,
      initial = original
    function send(message) {
      if (running) {
        pending = message
        return
      }
      running = true
      instance.postMessage({ ...message, original: initial })
      initial = undefined
    }
    instance.onmessage = ({ data }) => {
      running = false
      if (pending) {
        const next = pending
        pending = null
        send(next)
      } else show(data)
    }
    instance.onerror = (e) => api.fail(e.message || 'Comparison preview failed')
    worker.current = send
    return () => {
      instance.terminate()
      worker.current = null
    }
  }, [index, original])
  useEffect(() => {
    if (draft) worker.current?.({ tables, index, text: draft.text })
  }, [draft, tables, original])

  function open(i) {
    show(null)
    const source = i ? right : left
    const error = left?.error || right?.error
    if (error) return api.fail(error.message)
    if (left == null || right == null) return
    setDraft({ index: i, text: source.text, initial: source.text })
  }
  async function finish(next) {
    if (saving.current) return
    if (changed) {
      saving.current = true
      setDraft({ ...draft, saving: true })
      const ok = await api.modify(index, 'list', { text: draft.text })
      saving.current = false
      if (!ok) {
        setDraft(draft)
        return
      }
    }
    setDraft(null)
    if (typeof next === 'function') await next()
    else if (next != null) open(next)
  }
  const protect = (e) => {
    if (draft) e.preventDefault()
  }
  return {
    preview: changed && !preview?.error ? preview : null,
    index,
    close: (callback) => ({ onMouseDown: protect, onClick: () => finish(callback) }),
    controls(i) {
      if (!enabled || i === 2) return {}
      return {
        bottom: (
          <button
            className="paste-more"
            disabled={!!api.busy || !left || !right}
            onMouseDown={protect}
            onClick={() => finish(i)}
          >
            Paste more values...
          </button>
        ),
        editor: index === i && !draft.saving && (
          <ListEditor
            index={i}
            text={draft.text}
            update={(text) => setDraft({ ...draft, text })}
            finish={finish}
            cancel={() => setDraft(null)}
            error={preview?.error}
          />
        ),
      }
    },
    error: changed && preview?.error,
  }
}
