import React, { useState, useEffect } from 'react'
import { job } from './jobs.js'
import { sourceChange, assignSource } from './workflowState.js'
import { canonical, sharedColumns, restoreRoles, suggest, remapScope } from './columnRoles.js'
import { snapshot } from './pairedSources.js'
import './guided.css'

function Scope({ sheet }) {
  const scope = sheet.scope
  if (!scope) return null
  return (
    <details>
      <summary>Filtered snapshot</summary>
      {scope.filter && <div>Search · {scope.filter}</div>}
      {scope.repeated && <div>Repeated rows</div>}
      {Object.entries(scope.columnFilters || {}).map(([i, v]) => (
        <div key={i}>
          {sheet.columns[i]} · {v.exclude ? 'Except ' : ''}
          {v.values.join(', ')} {v.groups.flatMap((g) => g.rules.map((r) => r.op + ' ' + r.value)).join(', ')}
        </div>
      ))}
      {scope.tableFilter?.flatMap((g) =>
        g.rules.map((r, i) => (
          <div key={i}>
            {sheet.columns[r.column]} {r.op} {r.value}
          </div>
        )),
      )}
    </details>
  )
}

export function PairedSources({
  rows,
  state,
  update,
  perform,
  file,
  busy,
  uploadBusy,
  sourceTasks,
  importFiles,
  sourceDrop,
  setup,
}) {
  const [a, b] = setup.roles.map((k) => rows.find((r) => r.role === k))
  const x = a.sheet,
    y = b.sheet
  const scope = x?.scope && y ? remapScope(x, y) : null
  function assign(role, id) {
    update((s) => ({ bindings: assignSource(s, file, role, id) }))
  }
  function pair(first, second) {
    update((s) => ({ bindings: { ...s.bindings, [file]: { [a.role]: first?.id, [b.role]: second?.id } } }))
  }
  function upload(role, input) {
    if (input && !uploadBusy && !sourceTasks.has(role)) importFiles([input], true, { file, role })
  }
  React.useLayoutEffect(() => {
    sourceDrop.current = (e) => {
      const role =
        e.target.closest('[data-slot]')?.dataset.slot || (!x && !sourceTasks.has(a.role) ? a.role : b.role)
      const files = e.dataTransfer.files
      if (files.length !== 1 || !/[.](csv|tsv)$/i.test(files[0].name))
        return perform('Import', () => {
          throw Error('Drop one CSV or TSV per source.')
        })
      upload(role, files[0])
    }
    return () => {
      sourceDrop.current = null
    }
  })
  function slot({ role, label, sheet }) {
    const task = sourceTasks.get(role)
    return (
      <div className="paired-slot" data-slot={role}>
        <strong>{label}</strong>
        <select
          aria-label={label + ' source'}
          disabled={!!busy}
          value={sheet?.id || ''}
          onChange={(e) => assign(role, e.target.value)}
        >
          <option value="">Choose a saved source</option>
          {state.sheets
            .filter((s) => s.source)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {state.sheets.some((o) => o.source && o.name === s.name && o.id !== s.id)
                  ? ' · ' + s.id.slice(0, 6)
                  : ''}
              </option>
            ))}
        </select>
        <span className="muted">
          {sheet
            ? sheet.count.toLocaleString() +
              (sheet.count === 1 ? ' row · ' : ' rows · ') +
              sheet.columns.length +
              ' columns'
            : 'Drop a CSV here'}
        </span>
        {sheet && <Scope sheet={sheet} />}
        {task ? (
          <span>
            {task.file.name} · {task.status} {task.count.toLocaleString()}{' '}
            <button aria-label={'Cancel import for ' + label} onClick={task.cancel}>
              Cancel
            </button>
          </span>
        ) : (
          <label className="wf-upload">
            {sheet ? 'Add new file' : 'Choose file'}
            <input
              aria-label={'Upload ' + label}
              type="file"
              accept=".csv,.tsv"
              disabled={uploadBusy}
              onChange={(e) => {
                upload(role, e.target.files[0])
                e.target.value = ''
              }}
            />
          </label>
        )}
      </div>
    )
  }
  return (
    <>
      <div className="paired">
        {slot(a)}
        <button aria-label="Swap sources" title="Swap sources" disabled={!!busy} onClick={() => pair(y, x)}>
          ⇄
        </button>
        {slot(b)}
      </div>
      {y && (
        <div className="line">
          <button disabled={!!busy} onClick={() => pair(y, null)}>
            Use {b.label} as next {a.label}
          </button>
        </div>
      )}
      {x && y && (x.scope || y.scope) && (!scope || JSON.stringify(scope) !== JSON.stringify(y.scope)) && (
        <p className="line">
          Different filter scopes may affect which records match.
          {scope ? (
            <button
              disabled={!!busy}
              onClick={() =>
                perform('Applying filters', async () => {
                  const filtered = await snapshot({ ...y, ...scope })
                  update((s) => sourceChange(s, filtered, { file, role: b.role }))
                })
              }
            >
              Apply {a.label} filters to {b.label}
            </button>
          ) : (
            'Filters cannot be transferred. You can continue as loaded.'
          )}
        </p>
      )}
    </>
  )
}

export function ColumnRoles({ field, rows, setup, value, onChange, children }) {
  const [x, y] = setup.roles.map((k) => rows.find((r) => r.role === k).sheet)
  const { shared, excluded } = sharedColumns(x, y)
  const fields = restoreRoles(shared, value || [])
  const [step, advance] = useState(false),
    [search, find] = useState(''),
    [role, filter] = useState(''),
    [hint, setHint] = useState('')
  const keys = fields.filter((f) => f.role === 'Key')
  const missing = (value || []).filter((f) => !fields.some((c) => canonical(c.left) === canonical(f.left)))
  useEffect(() => {
    let live = true
    Promise.all([x, y].map((sheet) => job({ action: 'profile', sheet }))).then(
      (profiles) => {
        if (live) setHint(suggest(shared, profiles))
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [x.id, y.id])
  function set(name, role) {
    onChange(fields.map((f) => (f.left === name ? { ...f, role } : f)))
  }
  const rest = fields.filter((f) => f.role !== 'Key')
  const options = ['Compare', 'Context', 'Hide']
  const match = (f) => canonical(f.left).includes(canonical(search))
  const ready = keys.length > 0 && !missing.some((f) => f.role === 'Key')
  return (
    <div className="guided">
      <div className="line">
        {shared.length} shared columns
        {!!excluded.length && (
          <details>
            <summary>{excluded.length} excluded headers</summary>
            {excluded.map((f, i) => (
              <div key={i}>
                {f.name} · {f.reason}
              </div>
            ))}
          </details>
        )}
      </div>
      {shared.length < 2 && (
        <p role="alert">
          Choose two files with at least two unambiguous shared headers for the key and comparison.
        </p>
      )}
      {!!missing.length && (
        <p role="alert">
          Unavailable selections · {missing.map((f) => f.left + ' (' + f.role + ')').join(', ')}{' '}
          <button onClick={() => onChange(fields)}>Dismiss unavailable selections</button>
        </p>
      )}
      <h3>1. {field.keyLabel}</h3>
      <div className="line">
        {keys.map((f) => (
          <button
            aria-pressed="true"
            key={f.left}
            onClick={() => {
              set(f.left, 'Compare')
              advance(false)
            }}
          >
            {f.left} ×
          </button>
        ))}
        {step && ready && (
          <button
            onClick={() => {
              advance(false)
              find('')
            }}
          >
            Edit keys
          </button>
        )}
      </div>
      {!step || !ready ? (
        <>
          {hint && !keys.length && (
            <div className="line">
              <button onClick={() => set(hint, 'Key')}>Suggested key · {hint}</button>
              <span className="muted">
                Unique in the first 250 rows or fewer of each file. All rows checked on run.
              </span>
            </div>
          )}
          <input
            type="search"
            placeholder="Search keys"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          <div className="key-list">
            {rest.filter(match).map((f) => (
              <button
                key={f.left}
                onClick={() => {
                  set(f.left, 'Key')
                  find('')
                }}
              >
                + {f.left}
              </button>
            ))}
          </div>
          <button
            disabled={!ready}
            onClick={() => {
              advance(true)
              find('')
              onChange(fields)
            }}
          >
            Continue →
          </button>
        </>
      ) : (
        <>
          <h3>2. {field.label}</h3>
          <p className="muted">
            Compare detects differences. Context keeps values visible for reference. Hide omits the column.
          </p>
          <div className="line">
            <input
              type="search"
              placeholder="Search columns"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
            <select aria-label="Filter column roles" value={role} onChange={(e) => filter(e.target.value)}>
              <option value="">All roles</option>
              {options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            {['Compare', 'Hide'].map((o) => (
              <button
                key={o}
                onClick={() => onChange(fields.map((f) => (f.role === 'Key' ? f : { ...f, role: o })))}
              >
                {o} all
              </button>
            ))}
          </div>
          <p>{options.map((o) => o + ' ' + rest.filter((f) => f.role === o).length).join(' · ')}</p>
          <div className="role-list">
            {rest
              .filter((f) => match(f) && (!role || role === f.role))
              .map((f) => (
                <div key={f.left} role="group" aria-label={f.left}>
                  <span>{f.left}</span>
                  <div>
                    {options.map((o) => (
                      <button key={o} aria-pressed={o === f.role} onClick={() => set(f.left, o)}>
                        {o}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </div>
          {children}
        </>
      )}
    </div>
  )
}
