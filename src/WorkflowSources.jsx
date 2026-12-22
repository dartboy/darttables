import React, { useState } from 'react'
import Snapshot from './book/Snapshot.jsx'
import { linkedRoles } from './workflowState.js'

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

export default function WorkflowSources({
  state,
  rows,
  file,
  importFiles,
  perform,
  uploadBusy,
  sourceDrop,
  sourceTasks,
  children,
}) {
  const [target, choose] = useState()
  // Keep selection in upload order even if a smaller workbook opens first.
  const pending = [...sourceTasks.values()].find((t) => t.needsWorksheet && t.assignment.file === file)
  const available = (r) => !sourceTasks.has(r.role)
  const selected =
    rows.find((r) => r.role === target && available(r)) ||
    rows.find((r) => !r.sheet && available(r)) ||
    rows.find(available)
  function upload(row, input, replace) {
    if (!input || uploadBusy || !row || !available(row)) return
    const assignment = { file, role: row.role, replace }
    if (replace) {
      const users = linkedRoles(state, replace)
        .map((l) => l.label)
        .join('\n')
      if (!confirm('Replace ' + row.sheet.name + ' for all linked roles?\n' + users)) return
    }
    importFiles([input], true, assignment)
  }
  function picker(row, title, replace) {
    return (
      <label className="wf-upload">
        {title}
        <input
          type="file"
          aria-label={title + ' for ' + row.label}
          accept=".csv,.tsv,.ods,.xlsx"
          disabled={uploadBusy}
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
      {pending?.picker && (
        <div key={pending.id}>
          <strong>
            {rows.find((r) => r.role === pending.assignment.role)?.label} · {pending.file.name}
          </strong>
          <Snapshot
            {...pending.picker}
            i={pending.picker.book.first}
            sel={[1, 1, 1, 1]}
            source
            close={pending.cancel}
          />
        </div>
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
                  const task = sourceTasks.get(role)
                  return (
                    <tr
                      key={role}
                      data-role={role}
                      className={row === selected ? 'wf-target' : ''}
                      onClick={() => choose(role)}
                      onDragOver={() => choose(role)}
                    >
                      <td>{label}</td>
                      <td>{task?.file.name || sheet?.name || '—'}</td>
                      <td>
                        {task ? (
                          <span role="status">
                            {task.status === 'Queued' ? '—' : task.count.toLocaleString()}
                          </span>
                        ) : (
                          (sheet?.count.toLocaleString() ?? '—')
                        )}
                      </td>
                      <td>{!task && sheet?.imported ? new Date(sheet.imported).toLocaleString() : '—'}</td>
                      <td>
                        {task ? (
                          <span className="pill">
                            {task.picker && task !== pending ? 'Waiting for worksheet' : task.status}
                          </span>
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
                      <td>
                        {task ? (
                          <button aria-label={'Cancel import for ' + label} onClick={task.cancel}>
                            Cancel
                          </button>
                        ) : sheet ? (
                          picker(row, 'Replace', sheet.id)
                        ) : (
                          picker(row, 'Add file')
                        )}
                      </td>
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
