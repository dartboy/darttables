import { moved } from './columns.js'
import { useReorder } from './useReorder.js'
import React, { useState, useEffect } from 'react'
import { job } from './jobs.js'

export function ExportCSV({ sheet, perform, filtered }) {
  return (
    <button
      onClick={() =>
        perform('Downloading', async () => {
          const handle = await showSaveFilePicker({ suggestedName: sheet.name + '.csv' })
          await job({ action: 'export', sheet, handle, delimiter: ',' })
        })
      }
    >
      Download {filtered ? 'filtered' : sheet.name} CSV
    </button>
  )
}

export function GroupedReport({ s, result, perform, add, visible, inspect }) {
  const [request, set] = useState({ offset: 0, indices: [] })
  const [response, show] = useState()
  const [mode, view] = useState('Changes in focus'),
    [expanded, expand] = useState(false)
  const heading = React.useRef(null)
  React.useLayoutEffect(() => {
    heading.current.scrollIntoView({ block: 'start' })
  }, [])
  const { groups, columns } = s
  const { offset, indices, filter, category } = request
  const page = response?.request === request ? response.page : null
  const change = (patch) => set({ ...request, offset: 0, ...patch })
  useEffect(() => {
    let live = true
    const timer = setTimeout(
      () =>
        job({ action: 'blocks', sheet: { ...s, ...request } }).then(
          (page) => {
            if (live) show({ request, page })
          },
          (e) => {
            if (live) show({ request, error: e.message })
          },
        ),
      filter ? 180 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [request, s])
  const all = columns.map((_, i) => i)
  const chips = all.filter((i) => groups.counts[i]).sort((a, b) => groups.counts[b] - groups.counts[a])
  const changed = all.filter((i) => page?.counts[i]).sort((a, b) => page.counts[b] - page.counts[a])
  const fixed = all.slice(0, 1 + groups.keys)
  const priority = [...fixed, ...groups.context, ...changed]
  const defaults =
    mode === 'All selected columns' || !changed.length
      ? all
      : [...new Set(mode === 'Changed columns first' ? [...priority, ...all] : priority)]
  const [custom, setOrder] = useState()
  const order =
    custom?.mode === mode
      ? [
          ...custom.order.filter((i) => defaults.includes(i)),
          ...defaults.filter((i) => !custom.order.includes(i)),
        ]
      : defaults
  const reorder = useReorder((from, to) => setOrder({ mode, order: moved(order, from, to) }))
  const filtered = !!(category || indices.length || filter)
  function sticky(i) {
    if (i > groups.keys || fixed.some((j) => order[j] !== j)) return
    return {
      position: 'sticky',
      left: (i ? 108 + (i - 1) * 148 : 0) + 'px',
      width: i ? 148 : 108,
      minWidth: i ? 148 : 108,
      maxWidth: i ? 148 : 108,
    }
  }
  return (
    <div className="record-report">
      <div className="line report-heading" ref={heading}>
        <h3>{groups.breakdown}</h3>
        <span className="muted">
          {result.sources.map((x) => x.name).join(' → ')} · {new Date(result.created).toLocaleString()}
        </span>
      </div>
      <div className="line breakdown">
        {chips.slice(0, expanded ? undefined : 10).map((i) => (
          <button
            key={i}
            aria-pressed={indices.includes(i)}
            onClick={() =>
              change({
                category: '',
                indices: indices.includes(i) ? indices.filter((j) => j !== i) : [...indices, i],
              })
            }
          >
            {columns[i]} <strong>{groups.counts[i].toLocaleString()}</strong>
          </button>
        ))}
        {chips.length > 10 && (
          <button onClick={() => expand(!expanded)}>
            {expanded ? 'Show fewer' : 'Show all ' + chips.length}
          </button>
        )}
        {!chips.length && (
          <span>
            {groups.count
              ? 'No matched values changed.'
              : visible.some((o) => o.count)
                ? 'No confirmed changes. Check the remaining records in Needs Review.'
                : 'No differences found.'}
          </span>
        )}
      </div>
      <div className="wf-metrics">
        {result.metrics.map((m) => (
          <div key={m.name}>
            <span>{m.name}</span>
            <strong>{m.value.toLocaleString()}</strong>
          </div>
        ))}
      </div>
      {!!result.reconciliation?.length && (
        <details open>
          <summary>Reconciliation</summary>
          {result.reconciliation.map((r) => (
            <div key={r.label}>
              <b>
                {r.label} {r.total.toLocaleString()}
              </b>{' '}
              ={' '}
              {Object.entries(r.parts)
                .map(([k, v]) => v.toLocaleString() + ' ' + k.toLowerCase())
                .join(' + ')}{' '}
              <span className="balanced">✓</span>
            </div>
          ))}
        </details>
      )}
      <nav className="wf-tabs">
        {visible.map((o) => (
          <button key={o.id} aria-pressed={s === o} onClick={() => inspect(o)}>
            {o.name} ({(o.groups?.count ?? o.count).toLocaleString()})
          </button>
        ))}
      </nav>
      <div className="line">
        {['', ...groups.categories].map((c) => (
          <button
            key={c}
            aria-pressed={(category || '') === c}
            onClick={() => change({ category: c, indices: [] })}
          >
            {c || 'All changes'}
          </button>
        ))}
        <input
          type="search"
          placeholder="Search records"
          value={filter || ''}
          onChange={(e) => change({ filter: e.target.value })}
        />
        {filtered && <button onClick={() => set({ offset: 0, indices: [] })}>Clear filters</button>}
        <select aria-label="Column view" value={mode} onChange={(e) => view(e.target.value)}>
          {['Changes in focus', 'Changed columns first', 'All selected columns'].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </div>
      <div className="line">
        <ExportCSV sheet={s} perform={perform} />
        {filtered && <ExportCSV sheet={{ ...s, ...request }} perform={perform} filtered />}
        <button
          onClick={() =>
            perform('Copying', async () => {
              const id = crypto.randomUUID()
              add({ ...(await job({ action: 'copy', inputs: [s], target: id })), name: s.name, id })
            })
          }
        >
          Open as sheet
        </button>
      </div>
      {!page ? (
        response?.request === request ? (
          <p role="alert">{response.error}</p>
        ) : (
          'Loading records…'
        )
      ) : (
        <>
          <div className="line">
            <span>
              {page.total.toLocaleString()} matching {page.total === 1 ? 'record' : 'records'}
            </span>
            {page.total > 50 && (
              <>
                <button disabled={!offset} onClick={() => change({ offset: offset - 50 })}>
                  Previous
                </button>
                {offset + 1}–{Math.min(offset + 50, page.total)}
                <button disabled={offset + 50 >= page.total} onClick={() => change({ offset: offset + 50 })}>
                  Next
                </button>
              </>
            )}
          </div>
          {!!page.total && (
            <div className="grid grouped">
              <table>
                <thead>
                  <tr>
                    {order.map((i, j) => (
                      <th {...reorder(j)} style={sticky(i)} key={i}>
                        <button
                          title={columns[i]}
                          onClick={() => change({ sort: i, desc: request.sort === i && !request.desc })}
                        >
                          {columns[i]} {request.sort === i ? (request.desc ? '↓' : '↑') : ''}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {page.data.map((r, j) => (
                    <tr key={j} data-first={r.first} data-kind={r.kind}>
                      {order.map((i) => (
                        <td
                          key={i}
                          title={r.values[i]}
                          aria-label={
                            r.indices.includes(i)
                              ? columns[i] + ' changed · ' + (r.values[i] || 'blank')
                              : undefined
                          }
                          style={sticky(i)}
                          data-tone={r.indices.includes(i) ? (r.first ? 'warning' : 'good') : undefined}
                        >
                          {r.values[i]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}
