import React, { useState, useEffect } from 'react'
import Snapshot from './book/Snapshot.jsx'
import { client } from './book/client.js'
import { linkedRoles, sourceChange } from './workflowState.js'

export function sourceRows(state, file) {
  return Object.entries(state.catalog[file].sources).map(([role, spec]) => {
    const sheet = state.sheets.find((s) => s.source && s.id === state.bindings?.[file]?.[role])
    return {
      role,
      label: spec.label || role,
      sheet,
      missing: spec.columns.filter((c) => !sheet?.columns.includes(c)),
    }
  })
}

function WorkbookImport({ file, perform, onSnapshot, close }) {
  const [data, set] = useState()
  useEffect(() => {
    const api = client()
    let live = true
    api
      .request('open', {
        file,
        format: file.name.split('.').pop().toLowerCase(),
        temporary: true,
        id: crypto.randomUUID(),
      })
      .then(
        (book) => {
          if (live) set({ api, book })
        },
        (e) => {
          if (live) set({ error: e.message })
        },
      )
    return () => {
      live = false
      api.close()
    }
  }, [file])
  if (!data?.book)
    return (
      <section>
        {data?.error || 'Opening workbook…'} <button onClick={close}>Cancel</button>
      </section>
    )
  return (
    <Snapshot {...data} i={data.book.first} sel={[1, 1, 1, 1]} source {...{ perform, onSnapshot, close }} />
  )
}

export default function WorkflowSources({
  state,
  update,
  rows,
  file,
  importFiles,
  perform,
  busy,
  sourceDrop,
  sourceProgress,
  children,
}) {
  const [target, choose] = useState()
  const [pending, stage] = useState()
  const selected = rows.find((r) => r.role === target) || rows.find((r) => !r.sheet) || rows[0]
  function upload(row, input, replace) {
    if (!input || busy || pending || !row) return
    const assignment = { file, role: row.role, replace }
    if (replace) {
      const users = linkedRoles(state, replace)
        .map((l) => l.label)
        .join('\n')
      if (!confirm('Replace ' + row.sheet.name + ' for all linked roles?\n' + users)) return
    }
    if (/\.(xlsx|ods)$/i.test(input.name)) stage({ input, assignment })
    else importFiles([input], true, assignment)
  }
  function picker(row, title, replace) {
    return (
      <label className="wf-upload">
        {title}
        <input
          type="file"
          aria-label={title + ' for ' + row.label}
          accept=".csv,.tsv,.ods,.xlsx"
          disabled={!!busy || !!pending}
          onChange={(e) => {
            upload(row, e.target.files[0], replace)
            e.target.value = ''
          }}
        />
      </label>
    )
  }
  React.useLayoutEffect(() => {
    sourceDrop.current = (e) => {
      const row = rows.find((r) => r.role === e.target.closest('tr')?.dataset.role) || selected
      if (e.dataTransfer.files.length !== 1)
        return perform('Import', () => {
          throw Error('Drop one file at a time')
        })
      upload(row, e.dataTransfer.files[0], row?.sheet?.id)
    }
    return () => {
      sourceDrop.current = null
    }
  })
  return (
    <div className="wf-sources">
      {pending && (
        <WorkbookImport
          file={pending.input}
          perform={perform}
          close={() => stage(null)}
          onSnapshot={(sheet) =>
            update((current) =>
              sourceChange(
                current,
                { ...sheet, name: pending.input.name + ' · ' + sheet.name },
                pending.assignment,
              ),
            )
          }
        />
      )}
      <section>
        {rows.length ? (
          <>
            <table>
              <thead>
                <tr>
                  {['Source', 'File', 'Rows', 'Imported', 'Status', ''].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const { role, label, sheet, missing } = row
                  const loading = sourceProgress?.file === file && sourceProgress.role === role
                  return (
                    <tr
                      key={role}
                      data-role={role}
                      className={row === selected ? 'wf-target' : ''}
                      onClick={() => choose(role)}
                      onDragOver={() => choose(role)}
                    >
                      <td>{label}</td>
                      <td>{sheet?.name || '—'}</td>
                      <td>
                        {loading ? (
                          <span role="status">{sourceProgress.count.toLocaleString()}</span>
                        ) : (
                          sheet?.count.toLocaleString() ?? '—'
                        )}
                      </td>
                      <td>{sheet?.imported ? new Date(sheet.imported).toLocaleString() : '—'}</td>
                      <td>
                        {loading ? (
                          <span className="pill">Loading…</span>
                        ) : !sheet ? (
                          <span className="pill warning">Missing</span>
                        ) : missing.length ? (
                          <details>
                            <summary className="pill problem">
                              Missing {missing.length} column{missing.length === 1 ? '' : 's'}
                            </summary>
                            {missing.join(', ')}
                          </details>
                        ) : (
                          <span className="pill good">Ready</span>
                        )}
                      </td>
                      <td>{sheet ? picker(row, 'Replace', sheet.id) : picker(row, 'Add file')}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="muted">
              Drop one file on a row or anywhere on this tab to fill the highlighted row. Replace updates all
              linked roles.
            </p>
          </>
        ) : (
          'This workflow needs no sources.'
        )}
      </section>
      {children}
    </div>
  )
}
