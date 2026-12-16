import React, { useEffect, useRef, useState } from 'react'
import { OptionsMenu } from './Toolbar.jsx'
import Grid, { forgetSheet } from './Grid.jsx'
import { job } from './jobs.js'
import { useEditHistory } from './useEditHistory.js'

export default function WorkflowTable({ field, state, file, saveWorkflowTable, perform, fail, busy }) {
  const sheet = state.workflowTables?.[file]?.[field.name]
  const [grid, show] = useState(),
    [revision, reload] = useState(0),
    [active, focus] = useState(false)
  const box = useRef(),
    replace = useRef(false)
  useEffect(() => {
    if (!sheet) {
      if (replace.current) box.current?.focus()
      replace.current = false
      return
    }
    let live = true
    job({ action: 'page', sheet })
      .then((data) => {
        if (live) show({ ...data, sheet })
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    return () => {
      live = false
    }
  }, [sheet, revision])
  async function store(next) {
    await saveWorkflowTable(file, field.name, next)
    if (sheet && sheet.id !== next?.id) {
      forgetSheet(sheet.id)
      await job({ action: 'remove', sheet }).catch(() => {})
    }
  }
  function build(text) {
    perform('Preparing input', async () => {
      const target = crypto.randomUUID()
      const next = await job({
        action: 'scratch',
        target,
        op: sheet ? 'header' : 'paste',
        workflowInput: true,
        inputs: sheet ? [sheet] : [],
        name: field.label,
        headers: field.headers ?? true,
        text,
      })
      await store({ ...next, offset: 0, sort: null, columnFilters: {}, tableFilter: [], filter: '' })
    })
  }
  function mutate(action, extra) {
    perform('Saving', async () => {
      const patch = await job({ action, sheet, ...extra })
      if (patch) {
        await store({ ...sheet, ...patch })
        box.current?.focus({ preventScroll: true })
      }
      reload((n) => n + 1)
    })
  }
  useEditHistory(active && sheet && !busy, (action) => {
    if (grid?.[action]) mutate(action)
  })
  if (!sheet)
    return (
      <textarea
        ref={box}
        value=""
        onChange={() => {}}
        aria-label={field.label}
        placeholder="Paste table here"
        onPaste={(event) => {
          event.preventDefault()
          const text = event.clipboardData.getData('text/plain')
          if (text && !busy) build(text)
        }}
      />
    )
  return (
    <div
      className="wf-table"
      ref={box}
      tabIndex={-1}
      onFocus={() => focus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) focus(false)
      }}
    >
      <div className="line">
        <button
          disabled={!!busy}
          onClick={() => {
            replace.current = true
            perform('Replacing input', () => store(null))
          }}
        >
          Replace table
        </button>
        <OptionsMenu>
          <label>
            <input
              type="checkbox"
              disabled={!!busy}
              checked={!!sheet.first}
              onChange={(event) => {
                event.currentTarget.closest('[popover]').hidePopover()
                build()
              }}
            />{' '}
            First row contains headers
          </label>
        </OptionsMenu>
      </div>
      {grid?.sheet === sheet && (
        <Grid
          key={sheet.id}
          sheet={sheet}
          grid={grid}
          fail={fail}
          mutate={mutate}
          change={(_, patch) => store({ ...sheet, ...patch }).catch((e) => fail(e.message))}
          resizable
        />
      )}
    </div>
  )
}
