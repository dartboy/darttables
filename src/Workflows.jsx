import { arrange, physical } from './columns.js'
import { useReorder } from './useReorder.js'
import { ColumnRoles, PairedSources } from './Guided.jsx'
import { GroupedReport, ExportCSV } from './GroupedReport.jsx'
import { restoreRoles, sharedColumns } from './columnRoles.js'
import { Trash2 } from 'lucide-react'
import { IconPicker } from './icons.jsx'
import { useRange } from './useRange.js'
import { FilterTools, FilterHeader } from './Filters.jsx'
import WorkflowSources, { sourceRows } from './WorkflowSources.jsx'
import WorkflowTable from './WorkflowTable.jsx'
import { pinState, runFile, sharedBindings, fieldOptions, reconcileFields } from './workflowState.js'
import { parseInputs, pasteValues } from './validate.js'
import React, { useState } from 'react'
import { job } from './jobs.js'
function togglePin(state, update, file) {
  update({ pins: state.pins.includes(file) ? state.pins.filter((f) => f !== file) : [...state.pins, file] })
}
export function WorkflowActions({ state, update, file }) {
  const unavailable = sourceRows(state, file).filter((r) => !r.sheet || r.missing.length).length
  return (
    <>
      <button onClick={() => togglePin(state, update, file)}>
        {state.pins.includes(file) ? 'Unpin from sidebar' : 'Pin to sidebar'}
      </button>
      <span className={'pill ' + (unavailable ? 'warning' : 'good')}>
        {unavailable
          ? unavailable + ' source' + (unavailable === 1 ? '' : 's') + ' missing'
          : 'Sources ready'}
      </span>
    </>
  )
}
export function PinSettings({ state, update, busy }) {
  const { installed, pins } = state
  const [forgetting, setForgetting] = useState(false)
  async function forget(file, name) {
    const dependent = Object.entries(state.catalog).find(
      ([other, workflow]) => other !== file && Object.hasOwn(workflow.versions || {}, file),
    )
    if (dependent) {
      alert(`${dependent[1].name} imports ${file}. Remove that dependency before forgetting this workflow.`)
      return
    }
    if (
      !confirm(
        `Forget ${name}? Its settings and saved inputs will be removed. Sources and run history will be kept.`,
      )
    )
      return
    const patch = {
      installed: installed.filter((f) => f !== file),
      pins: pins.filter((f) => f !== file),
    }
    for (const key of [
      'modules',
      'catalog',
      'bindings',
      'workflowIcons',
      'workflowSetup',
      'workflowDrafts',
      'workflowTables',
    ]) {
      if (!Object.hasOwn(state[key] || {}, file)) continue
      patch[key] = { ...state[key] }
      delete patch[key][file]
    }
    setForgetting(true)
    try {
      await update(patch)
    } finally {
      setForgetting(false)
    }
  }
  function move(index, by) {
    const next = [...pins]
    next.splice(index + by, 0, ...next.splice(index, 1))
    update({ pins: next })
  }
  if (!installed.length) return null
  return (
    <div className="wf-settings">
      <h3>Workflow sidebar</h3>
      {[...pins, ...installed.filter((f) => !pins.includes(f))].map((file, i) => {
        const name = state.catalog[file]?.name || file
        return (
          <div key={file} className="line">
            <label>
              <input
                type="checkbox"
                checked={pins.includes(file)}
                onChange={() => togglePin(state, update, file)}
              />{' '}
              {name}
            </label>
            <IconPicker {...{ file, name, state, update }} />
            {i < pins.length && (
              <>
                <button disabled={!i} aria-label={'Move ' + name + ' up'} onClick={() => move(i, -1)}>
                  ↑
                </button>
                <button
                  disabled={i === pins.length - 1}
                  aria-label={'Move ' + name + ' down'}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </button>
              </>
            )}
            {file.endsWith('.ts') && installed.includes(file) && (
              <button
                className="wf-forget"
                title="forget workflow"
                aria-label={'Forget workflow ' + name}
                disabled={!!busy || forgetting}
                onClick={() => forget(file, name)}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
function Paste({ field, value, onChange, preview }) {
  const { items, unique, invalid } = preview
  const noun = field.noun || 'values'
  return (
    <>
      <span className="pill neutral">
        {items.length !== unique ? items.length.toLocaleString() + ' total · ' : ''}
        {unique.toLocaleString()} unique {noun}
      </span>
      <textarea rows={8} placeholder="Paste here" value={value} onChange={(e) => onChange(e.target.value)} />
      {invalid.length > 0 && (
        <details>
          <summary className="pill warning">
            {invalid.length} {field.ignoreInvalid ? 'ignored' : 'invalid'}
          </summary>
          <pre>
            {invalid.slice(0, 200).join('\n')}
            {invalid.length > 200 ? '\n…' : ''}
          </pre>
        </details>
      )}
    </>
  )
}
function History({ runs, open }) {
  return (
    <section>
      {!runs.length && 'No completed runs yet.'}
      {runs.map((r) => (
        <div className="line wf-history" key={r.created}>
          <strong>{r.name}</strong> {r.summary}{' '}
          <span className="muted">{new Date(r.created).toLocaleString()}</span>
          <button onClick={() => open(r)}>Open run</button>
        </div>
      ))}
    </section>
  )
}
function Form(props) {
  const { state, file, update, perform, status, busy } = props
  const w = state.catalog[file],
    rows = sourceRows(state, file)
  const runs = state.runs.filter((r) => runFile(r) === file)
  const { route, navigate } = props
  const past = route.run && route.run !== runs[0] ? route.run : null
  function view(run) {
    navigate({ page: file, tab: 'Run', run })
  }
  const result = past || runs[0]
  React.useEffect(() => {
    if (w.setup) fold(!!route.run)
  }, [route.run, w.setup])
  const tab = route.tab || 'Run'
  const switchTo = (tab) => navigate({ page: file, tab })
  const settings = w.settings || []
  const headers = Object.fromEntries(rows.map((r) => [r.role, r.sheet?.columns || []]))
  const signature = JSON.stringify([settings, headers], (_, v) => (v instanceof RegExp ? String(v) : v))
  const saved = state.workflowSetup?.[file] || {}
  const { values: setup, removed } = reconcileFields(settings, headers, saved)
  const [draft, setDraft] = useState(() => (w.setup && state.workflowDrafts?.[file]) || {})
  const [draftHeaders, setHeaders] = useState(headers)
  const params = reconcileFields(w.inputs, headers, { values: draft, headers: draftHeaders }).values
  function set(value) {
    setDraft(value)
    setHeaders(headers)
    if (w.setup) update((s) => ({ workflowDrafts: { ...s.workflowDrafts, [file]: value } }))
  }
  function saveSetup(values) {
    update((s) => ({ workflowSetup: { ...s.workflowSetup, [file]: { ...saved, values, headers } } }))
  }
  const setupRef = React.useRef()
  React.useEffect(() => {
    if (tab === 'Sources' && route.configure) setupRef.current?.focus()
  }, [tab, route.configure])
  const guided = w.inputs.find((i) => i.kind === 'columnRoles')
  const paired = w.setup?.roles.map((role) => rows.find((r) => r.role === role).sheet)
  const conditions = { ...setup, ...params }
  const visible = (f) => !f.when || conditions[f.when.field] === f.when.equals
  const tables = {}
  for (const f of w.inputs.filter((i) => i.kind === 'tableInput' && visible(i))) {
    const sheet = state.workflowTables?.[file]?.[f.name]
    if (sheet) tables[f.name] = sheet
  }
  const previews = React.useMemo(
    () =>
      new Map(
        w.inputs
          .filter((i) => i.kind === 'paste')
          .map((i) => [i, pasteValues(i, draft[i.name] ?? i.default)]),
      ),
    [w.inputs, draft],
  )
  const [folded, fold] = useState(!!(w.setup && route.run))
  const [config, edit] = useState(JSON.stringify(w.config, null, 2))
  const unavailable = rows.some((r) => !r.sheet || r.missing.length)
  let invalid, parsed, parsedSetup
  try {
    parsedSetup = parseInputs(settings, setup, undefined, conditions)
  } catch (e) {
    invalid = e.message
  }
  const showSetup = settings.length > 0 && (signature !== saved.completed || !!invalid)
  try {
    if (guided && !unavailable) {
      const selection = restoreRoles(sharedColumns(...paired).shared, draft[guided.name] || [])
      if (!selection.some((f) => f.role === 'Key') || !selection.some((f) => f.role === 'Compare'))
        throw Error('Choose a key and at least one column to compare.')
      params[guided.name] = selection
    }
    for (const f of w.inputs)
      if (f.kind === 'tableInput' && visible(f) && f.required && !tables[f.name])
        throw Error(f.label + ' is required')
    parsed = parseInputs(
      w.inputs.filter((i) => i.kind !== 'tableInput'),
      params,
      previews,
      conditions,
    )
  } catch (e) {
    invalid ||= e.message
  }
  function run() {
    perform('Running', async () => {
      const inputs = rows.map((r) => r.sheet)
      if (w.setup) {
        const { usage, quota } = await navigator.storage.estimate()
        const bytes = inputs.reduce((sum, x) => sum + (x.bytes || 0), 0)
        if (
          quota - usage < Math.max(bytes * 1.5, 100000000) &&
          !confirm('Local storage may be insufficient for indexes and a large result. Continue?')
        )
          return
      }
      const result = await job(
        {
          action: 'workflow',
          modules: state.modules,
          file,
          params: parsed,
          setup: parsedSetup,
          tables,
          config: w.config,
          inputs,
        },
        status,
      )
      result.summary ||=
        w.inputs
          .filter(visible)
          .map((i) => {
            if (i.kind === 'tableInput') return i.label + ' · ' + (tables[i.name]?.count || 0) + ' rows'
            const v = params[i.name]
            return i.kind === 'paste'
              ? previews.get(i).items.length + ' ' + (i.noun || i.label)
              : i.label + ' · ' + String(v)
          })
          .join(' / ') || w.name
      update((current) => ({
        runs: [result, ...current.runs],
        ...(settings.length
          ? {
              workflowSetup: {
                ...current.workflowSetup,
                [file]: { values: setup, headers, completed: signature },
              },
            }
          : {}),
      }))
      view(result)
      fold(!!w.setup)
    })
  }
  const submit = (
    <div className="line">
      <button className="primary" disabled={!!busy || unavailable || !!invalid} onClick={run}>
        {w.setup?.submit || 'Run workflow'}
      </button>
      {settings.length > 0 && (
        <button onClick={() => navigate({ page: file, tab: 'Sources', configure: true })}>
          Configure setup
        </button>
      )}
      <span className="muted">
        {unavailable ? 'Add the missing sources on the Sources tab first.' : invalid}
      </span>
    </div>
  )
  const renderFields = (fields, values, saveValues) => (
    <>
      {' '}
      <div className="wf-inputs">
        {fields.map((i) => {
          if (i.kind === 'columnRoles') return null
          if (!visible(i)) return null
          const onChange = (v) => saveValues({ ...values, [i.name]: v })
          const value = values[i.name]
          const options = fieldOptions(i, headers)
          const style = { maxWidth: i.maxWidth ? 'min(100%, ' + i.maxWidth + 'px)' : undefined }
          if (i.kind === 'tableInput')
            return (
              <div key={i.name} style={style} className="wf-table-field">
                <strong>{i.label}</strong>
                <WorkflowTable {...props} field={i} />
                <small>{i.help}</small>
              </div>
            )
          if (['columnPicker', 'checkboxList'].includes(i.kind)) {
            const keys = options.map((o) => o.value ?? o)
            return (
              <div key={i.name} style={style}>
                <fieldset className="wf-checks">
                  <legend>{i.label}</legend>
                  <div className="line">
                    <button type="button" onClick={() => onChange(keys)}>
                      Select all
                    </button>
                    <button type="button" onClick={() => onChange([])}>
                      Clear
                    </button>
                    <small>
                      {value.length} / {keys.length}
                    </small>
                  </div>
                  <div>
                    {options.map((o) => {
                      const key = o.value ?? o
                      return (
                        <label key={key}>
                          <input
                            type="checkbox"
                            checked={value.includes(key)}
                            onChange={(e) =>
                              onChange(keys.filter((k) => (k === key ? e.target.checked : value.includes(k))))
                            }
                          />
                          {o.label ?? key}
                        </label>
                      )
                    })}
                    {!keys.length && <small>No choices available</small>}
                  </div>
                </fieldset>
                <small>{i.help}</small>
              </div>
            )
          }
          return (
            <div style={style} className={i.kind === 'paste' ? 'wf-wide' : ''} key={i.name}>
              <label>
                {i.label}{' '}
                {i.kind === 'paste' ? (
                  <Paste
                    field={i}
                    preview={previews.get(i) ?? pasteValues(i, value)}
                    {...{ value, onChange }}
                  />
                ) : i.kind === 'textarea' ? (
                  <textarea value={value} onChange={(e) => onChange(e.target.value)} />
                ) : i.kind === 'checkbox' ? (
                  <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
                ) : ['multi', 'select'].includes(i.kind) ? (
                  <select
                    multiple={i.kind === 'multi'}
                    value={value}
                    onChange={(e) => {
                      const selected = Array.from(e.target.selectedOptions, (o) =>
                        options?.find((x) => String(x.value ?? x) === o.value),
                      ).map((x) => x?.value ?? x)
                      onChange(i.kind === 'multi' ? selected : (selected[0] ?? ''))
                    }}
                  >
                    {i.kind === 'select' && <option value="">Choose…</option>}
                    {options?.map((x) => (
                      <option key={x.value ?? x} value={x.value ?? x}>
                        {x.label ?? x}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={i.kind}
                    min={i.min}
                    max={i.max}
                    value={value}
                    onChange={(e) =>
                      onChange(
                        i.kind === 'number' && e.target.value !== ''
                          ? Number(e.target.value)
                          : e.target.value,
                      )
                    }
                  />
                )}
              </label>
              <small>{i.help}</small>
            </div>
          )
        })}
      </div>
    </>
  )
  const controls = (
    <>
      {renderFields(w.inputs, params, set)}
      {submit}
    </>
  )
  const setupPane = settings.length > 0 && (
    <section ref={setupRef} className="wf-setup" tabIndex={-1}>
      <h3>Setup</h3>
      {removed.length > 0 && <p role="alert">No longer available: {removed.join(', ')}</p>}
      {saved.completed && saved.completed !== signature && <p>Review your setup before running again.</p>}
      {renderFields(settings, setup, saveSetup)}
    </section>
  )
  return (
    <div className="wf">
      <nav className="wf-tabs" aria-label="Workflow">
        {['Run', 'History', 'Sources'].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => switchTo(t)}>
            {t}
            {t === 'History' ? ' (' + runs.length + ')' : ''}
          </button>
        ))}
      </nav>
      {tab === 'History' ? (
        <History
          runs={runs}
          open={(r) => {
            view(r)
            fold(!!w.setup)
          }}
        />
      ) : tab === 'Sources' ? (
        <WorkflowSources {...props} rows={rows}>
          {setupPane}
          {(w.api !== 2 || Object.keys(w.config).length > 0) && (
            <section>
              <details>
                <summary>Advanced workflow settings (JSON)</summary>
                <textarea value={config} onChange={(e) => edit(e.target.value)} />
                <button
                  disabled={!!busy}
                  onClick={() =>
                    perform('Validating', async () => {
                      const info = await job({
                        action: 'validate',
                        file,
                        modules: state.modules,
                        config: JSON.parse(config),
                      })
                      update((current) => ({ catalog: { ...current.catalog, [file]: info } }))
                    })
                  }
                >
                  Save configuration
                </button>
              </details>
            </section>
          )}
        </WorkflowSources>
      ) : (
        <>
          {showSetup && setupPane}
          <section className={folded ? 'wf-compact' : ''}>
            {!folded && w.setup && <PairedSources {...props} rows={rows} setup={w.setup} />}
            {folded ? (
              <button className="wf-fold" onClick={() => fold(false)}>
                ▸ {result?.summary} · Change inputs
              </button>
            ) : guided ? (
              !unavailable && (
                <ColumnRoles
                  key={paired.map((s) => s.id).join()}
                  field={guided}
                  rows={rows}
                  setup={w.setup}
                  value={draft[guided.name]}
                  onChange={(v) => set({ ...draft, [guided.name]: v })}
                >
                  {controls}
                </ColumnRoles>
              )
            ) : (
              controls
            )}
            {folded && !w.setup && submit}
          </section>
          {past && past !== runs[0] && (
            <p>
              Showing a past run. <button onClick={() => view(runs[0])}>Go to latest</button>
            </p>
          )}
          {result && (!w.setup || folded) && <Result key={result.created} result={result} {...props} />}
        </>
      )}
    </div>
  )
}
function Flag({ flag, tone, note }) {
  const id = React.useId()
  const tip = React.useRef(null)
  function show(event) {
    const box = event.currentTarget.getBoundingClientRect()
    const el = tip.current
    el.showPopover()
    el.style.left = Math.max(8, Math.min(box.left, window.innerWidth - el.offsetWidth - 8)) + 'px'
    el.style.top =
      (box.bottom + el.offsetHeight + 12 <= window.innerHeight
        ? box.bottom + 4
        : Math.max(8, box.top - el.offsetHeight - 4)) + 'px'
  }
  function hide() {
    tip.current.hidePopover()
  }
  if (!note) return <span className={'pill ' + tone}>{flag}</span>
  return (
    <span
      className={'pill ' + tone}
      tabIndex={0}
      aria-describedby={id}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={(event) => {
        if (event.key === 'Escape') hide()
      }}
    >
      {flag}
      <span ref={tip} id={id} role="tooltip" popover="manual" className="flag-note">
        {note}
      </span>
    </span>
  )
}
function Cell({ selection, value, flags, notes, column, related, follow }) {
  if (value && related.length)
    return (
      <td {...selection}>
        <button title="Show related rows" onClick={() => follow(related[0], 0, { column, value })}>
          {value}
        </button>
      </td>
    )
  if (!value || flags?.column !== column) return <td {...selection}>{value}</td>
  return (
    <td {...selection}>
      {value.split(' · ').map((flag) => {
        const prefix = Object.keys(flags.prefixTones || {})
          .filter((k) => flag.startsWith(k))
          .sort((a, b) => b.length - a.length)[0]
        const tone = flags.tones?.[flag] ?? flags.prefixTones?.[prefix] ?? 'neutral'
        return <Flag key={flag} flag={flag} tone={tone} note={notes?.[flag]} />
      })}
    </td>
  )
}
function Result({ result, perform, add, route, navigate, fail }) {
  const [request, select] = useState({ s: route.output || result.outputs[0], offset: 0, filters: {} })
  const [response, show] = useState()
  const { s, offset, related } = request
  const groups = [...new Set(result.outputs.map((o) => o.group).filter(Boolean))]
  const group = request.group || s?.group || groups[0]
  const visible = result.outputs.filter((o) => !o.group || o.group === group)
  const data = response?.request === request ? response.data : undefined
  React.useLayoutEffect(() => {
    const target = route.output || result.outputs[0]
    select((prev) => (prev.s === target ? prev : { s: target, offset: 0, filters: prev.filters }))
  }, [route.output, result])
  const showNotes = data && Object.values(data.details).some((d) => d.notes)
  const sheet = { ...s, ...request.filters[s?.id], offset, related }
  const reorder = useReorder((from, to) => change(arrange(sheet, from, to)))
  const range = useRange(
    data?.rows,
    data?.rows.length,
    s?.columns.length,
    (a, b) => data.rows[a][b + 1],
    fail,
    { sheet, total: data?.total },
  )
  function inspect(s, offset = 0, related) {
    if (s !== request.s) navigate({ ...route, run: result, output: s })
    select({ filters: request.filters, s, offset, related, group: s.group || group })
  }
  function change(patch) {
    select({
      ...request,
      offset: 0,
      filters: { ...request.filters, [s.id]: { ...request.filters[s.id], ...patch } },
    })
  }
  React.useEffect(() => {
    if (!s || s.groups) return
    let live = true
    job({ action: 'page', sheet }).then(
      (page) => {
        if (live) show({ request, data: { ...page, s, offset, related } })
      },
      (e) => {
        if (live) show({ request, error: e.message })
      },
    )
    return () => {
      live = false
    }
  }, [request])
  return (
    <section className="wf-results">
      {s?.groups && <GroupedReport key={s.id} {...{ s, result, perform, add, inspect, visible }} />}
      {!s?.groups && result.metrics.length > 0 && (
        <>
          <div className="line">
            <h3>Results</h3>
            <span className="pill good">Completed</span>
            <span className="muted">{new Date(result.created).toLocaleString()}</span>
          </div>
          <div className="wf-metrics">
            {result.metrics.map((m) => (
              <div key={m.name}>
                <span className="muted">{m.name}</span>
                <strong data-tone={m.tone}>{m.value.toLocaleString()}</strong>
              </div>
            ))}
          </div>
        </>
      )}
      {groups.length > 0 && (
        <div className="line">
          {result.switcherLabel}
          {groups.map((g) => (
            <button
              key={g}
              aria-pressed={group === g}
              onClick={() => inspect(result.outputs.find((o) => o.group === g))}
            >
              {g}
            </button>
          ))}
        </div>
      )}
      {s?.groups ? null : visible.length > 1 ? (
        <nav className="wf-tabs" aria-label="Outputs">
          {visible.map((o) => (
            <button key={o.id} aria-pressed={s === o} onClick={() => inspect(o)}>
              {o.name} ({(o.groups?.count ?? o.count).toLocaleString()})
            </button>
          ))}
        </nav>
      ) : s ? (
        <h3>
          {s.name} ({s.count.toLocaleString()})
        </h3>
      ) : (
        <p>This run made no output tables.</p>
      )}
      {s &&
        !s.groups &&
        !data &&
        (response?.request === request ? (
          <p role="alert">
            {response.error} <button onClick={() => inspect(s, offset, related)}>Retry</button>
          </p>
        ) : (
          'Loading table…'
        ))}
      {data && (
        <>
          {data.related && (
            <p>
              {data.s.name} · {data.related.column} = {data.related.value} · {data.total} rows{' '}
              <button onClick={() => inspect(data.s)}>Show all</button>
            </p>
          )}
          <button
            onClick={() =>
              perform('Copying', async () => {
                const id = crypto.randomUUID()
                add({
                  ...(await job({ action: 'copy', inputs: [sheet], target: id })),
                  name: data.s.name,
                  id,
                })
              })
            }
          >
            {data.related ? 'Open entire table as sheet' : 'Open as sheet'}
          </button>
          <ExportCSV
            sheet={{ ...data.s, columns: sheet.columns, columnOrder: sheet.columnOrder }}
            perform={perform}
          />
          <FilterTools {...{ sheet, change }} total={data.total} />
          <div className="grid" {...range.container}>
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  {showNotes && <th>Details</th>}
                  {sheet.columns.map((c, i) => (
                    <th key={i} {...reorder(i)} aria-selected={range.selectedColumn(i)}>
                      <FilterHeader selectColumn={range.selectColumn} {...{ sheet, change }} column={i} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map(([rid, ...r], row) => (
                  <tr key={rid} className={data.details[rid]?.style}>
                    <td {...range.rowNumber(row)}>{rid}</td>
                    {showNotes && (
                      <td>
                        {data.details[rid]?.notes && (
                          <details>
                            <summary>Notes</summary>
                            <pre>{JSON.stringify(data.details[rid].notes, null, 2)}</pre>
                          </details>
                        )}
                      </td>
                    )}
                    {r.map((v, i) => (
                      <Cell
                        selection={{
                          ...range.cell(row, i),
                          'data-tone': data.details[rid]?.cells?.[physical(sheet, i)],
                        }}
                        key={i}
                        flags={data.s.flags}
                        notes={data.details[rid]?.notes}
                        column={sheet.columns[i]}
                        value={v}
                        follow={inspect}
                        related={result.outputs.filter(
                          (other) =>
                            !other.groups &&
                            other.id !== data.s.id &&
                            other.columns.includes(sheet.columns[i]) &&
                            other.group === data.s.group &&
                            data.s.flags?.column !== sheet.columns[i],
                        )}
                      />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button disabled={!data.offset} onClick={() => inspect(data.s, data.offset - 100, data.related)}>
            Previous
          </button>
          <button
            disabled={data.offset + 100 >= data.total}
            onClick={() => inspect(data.s, data.offset + 100, data.related)}
          >
            Next
          </button>
        </>
      )}
      <details>
        <summary>Issues ({result.issues.length}) and run details</summary>
        <pre>{JSON.stringify({ ...result, outputs: undefined }, null, 2)}</pre>
      </details>
    </section>
  )
}
export default function Workflows(props) {
  const { state, update, perform, page } = props
  const selected = props.route.run
  const select = (run) => props.navigate({ page, run })
  const install = (files) =>
    perform('Checking workflows', async () => {
      if (
        !confirm(
          'Install trusted code only. These files and their tests can affect local DartTables data. Continue?',
        )
      )
        return
      const modules = { ...state.modules },
        catalog = {},
        names = new Set()
      for (const file of files.filter((f) => f.name.endsWith('.ts'))) {
        if (names.has(file.name)) throw Error('Duplicate filename ' + file.name)
        names.add(file.name)
        modules[file.name] = await file.text()
      }
      if (!names.size) throw Error('Choose a folder containing TypeScript workflows')
      for (const file of Object.keys(modules)) {
        try {
          const config = state.modules[file] === modules[file] ? state.catalog?.[file]?.config : undefined
          catalog[file] = await job({ action: 'validate', modules, file, config })
        } catch (e) {
          if (names.has(file) || e.message === 'Cancelled') throw e
          catalog[file] = { error: e.message }
        }
      }
      update((current) => {
        const bindings = { ...current.bindings }
        for (const file of names) {
          if (bindings[file])
            bindings[file] = Object.fromEntries(
              Object.entries(bindings[file]).filter(([role]) => Object.hasOwn(catalog[file].sources, role)),
            )
        }
        const workflowTables = { ...current.workflowTables }
        for (const file of names) {
          const fields = catalog[file].inputs.filter((i) => i.kind === 'tableInput')
          workflowTables[file] = Object.fromEntries(
            Object.entries(workflowTables[file] || {}).filter(([key]) => fields.some((f) => f.name === key)),
          )
        }
        return {
          modules,
          catalog,
          workflowTables,
          bindings: sharedBindings(catalog, bindings),
          ...pinState(current, catalog),
        }
      })
      if (names.size === 1) props.go([...names][0])
    })
  if (page === 'History')
    return selected ? (
      <div className="wf">
        <div className="line">
          <button onClick={() => select(null)}>All runs</button>
          {selected.name} · {new Date(selected.created).toLocaleString()}
        </div>
        <Result key={selected.created} result={selected} {...props} />
      </div>
    ) : (
      <div className="wf">
        <History runs={state.runs} open={select} />
      </div>
    )
  if (page !== 'Custom Workflows') return <Form {...props} file={page} />
  return (
    <div className="wf">
      <div className="line">
        <a href="./workflow_guide.md" download="workflow_guide.md">
          Download workflow guide
        </a>
        {['files', 'folder'].map((type) => (
          <label className="primary" key={type}>
            Install {type}
            <input
              type="file"
              hidden
              multiple
              disabled={!!props.busy}
              accept=".ts"
              {...(type === 'folder' ? { webkitdirectory: '' } : {})}
              onChange={(e) => {
                install([...e.target.files])
                e.target.value = ''
              }}
            />
          </label>
        ))}
      </div>
      <section className="wf-intro">
        <h3>How to use custom workflows</h3>
        <p>Download the workflow guide and give it to an AI chatbot along with a request like this one.</p>
        <blockquote>
          Read workflow_guide.md and create a workflow called Compare CSVs. Use two files with the same
          headers. Show unique rows in one table and rows in both files in another. Let me choose which
          columns determine a match and which to include in the output using scrollable lists of checkboxes.
        </blockquote>
        <p>
          Answer any questions about how your data should be handled. Review the resulting{' '}
          <code>compare-csv.ts</code> file, then use Install files above. You can pin workflows to your
          sidebar.
        </p>
      </section>
      <div className="wf-picker">
        {Object.entries(state.catalog || {}).map(([name, w]) =>
          w.error ? (
            <p key={name} role="alert">
              Disabled · {w.error}
            </p>
          ) : (
            <button key={name} onClick={() => props.go(name)}>
              <strong>{w.name}</strong>
              {state.pins.includes(name) && <span className="pill info">Pinned</span>}
              <p>{w.description}</p>
              <span className="muted">
                Needs{' '}
                {Object.entries(w.sources)
                  .map(([key, s]) => s.label || key)
                  .join(', ') || 'no sources'}
              </span>
            </button>
          ),
        )}
      </div>
      {!state.installed.length && <p>Install a trusted TypeScript workflow to get started.</p>}
    </div>
  )
}
