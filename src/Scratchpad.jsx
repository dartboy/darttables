import React, { useState, useEffect } from 'react'
import { CircleX, ClipboardPaste, Undo2, Redo2, ArrowUpRight } from 'lucide-react'
import { Progress } from './Preview.jsx'
import { Menu, OptionsMenu } from './Toolbar.jsx'
import { FilterTools } from './Filters.jsx'
import Grid from './Grid.jsx'
import { letter } from './book/core.js'
import { job } from './jobs.js'
import { useListEditor } from './useListEditor.jsx'
import { readPaste } from './useScratch.js'
import './scratch.css'

const page = 'Scratchpad'
const number = (n) => n.toLocaleString()
function History({ history, navigate, discard }) {
  return (
    <section>
      <p className="muted">
        The latest 20 entries stay in this browser across restarts. Workspace backups exclude Scratchpad
        history.
      </p>
      {history.map(({ id, created, tables }) => {
        const [left, right, result] = tables
        const name = right ? left.name + ' vs ' + right.name : left.name
        return (
          <div className="line scratch-item" key={id}>
            <strong>{name}</strong>
            <span>
              {right ? 'Comparison' : left.columns.length > 1 ? 'Table' : left.count === 1 ? 'Value' : 'List'}
            </span>
            <span>
              {result ? number(result.count) + ' values' : number(left.count) + ' × ' + left.columns.length}
            </span>
            <small>{new Date(created).toLocaleString()}</small>
            <button onClick={() => navigate({ page, entry: id })}>Open</button>
            <button aria-label={'Delete ' + name} onClick={() => discard(id)}>
              Delete
            </button>
          </div>
        )
      })}
      {!!history.length && <button onClick={() => discard()}>Clear history</button>}
    </section>
  )
}
function SavedTable({ savedTables, busy, onSelect, label = 'Use saved table' }) {
  return (
    <select
      aria-label={label}
      value=""
      disabled={!!busy || !savedTables.length}
      title={savedTables.length ? 'Copy all rows with existing headers' : 'No saved Workbook tables'}
      onChange={(e) => {
        const saved = savedTables.find((sheet) => sheet.id === e.target.value)
        onSelect(saved)
      }}
    >
      <option disabled value="">
        Use saved table
      </option>
      {savedTables.map((sheet) => (
        <option key={sheet.id} value={sheet.id}>
          {sheet.name}
          {sheet.closed && ' (closed)'}
        </option>
      ))}
    </select>
  )
}
function Second({ index, modify, close, busy, table, promote, savedTables }) {
  const [headers, setHeaders] = useState(false)
  const kind = table ? 'table' : 'list'
  const [text, set] = useState('')
  const [choices, choose] = useState()
  async function accept(value, column) {
    const result = await modify(index, 'paste', {
      text: value,
      single: !table,
      column,
      table,
      headers,
      promoteFirst: promote && headers,
    })
    if (result?.choices) choose(result.choices)
    if (result === true) close()
  }
  return (
    <div className="scratch-pane scratch-second">
      <div className="tools">
        <strong>
          {index ? 'Second' : 'First'} {kind}
        </strong>
        {table && (
          <label>
            <input type="checkbox" checked={headers} onChange={(e) => setHeaders(e.target.checked)} /> Use
            first row as headers{promote && ' in pasted tables'}
          </label>
        )}
        {table && index === 1 && (
          <SavedTable
            savedTables={savedTables}
            busy={busy}
            onSelect={async (saved) => {
              if (await modify(index, 'saved', { inputs: [saved], promoteFirst: promote && headers })) close()
            }}
          />
        )}
        <button onClick={close}>Cancel</button>
      </div>
      <textarea
        aria-label={(index ? 'Paste a second ' : 'Paste a replacement ') + kind}
        autoFocus
        placeholder={table ? 'Paste a table or list' : 'Paste values'}
        value={text}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close()
        }}
        onChange={(e) => {
          choose(null)
          set(e.target.value)
        }}
        onPaste={(e) => {
          const value = e.clipboardData.getData('text/plain')
          if (!value.trim()) return
          e.preventDefault()
          set(value)
          accept(value)
        }}
      />
      {choices ? (
        <select aria-label="Choose column" defaultValue="" onChange={(e) => accept(text, +e.target.value)}>
          <option disabled value="">
            Choose a column
          </option>
          {choices.map((v, i) => (
            <option key={i} value={i}>
              {v}
            </option>
          ))}
        </select>
      ) : (
        text.trim() && (
          <button disabled={!!busy} onClick={() => accept(text)}>
            Use {kind}
          </button>
        )
      )}
    </div>
  )
}
function Title({ sheet, index, modify }) {
  const [name, set] = useState(sheet.name)
  useEffect(() => set(sheet.name), [sheet.name])
  if (sheet.flags) return <h3>Comparison</h3>
  return (
    <input
      className="scratch-name"
      aria-label={
        index ? (sheet.columns.length > 1 ? 'Second table name' : 'Second list name') : 'Pasted name'
      }
      value={name}
      onChange={(e) => set(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') set(sheet.name)
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
      onBlur={async () => {
        if (!name.trim() || name.trim() === sheet.name) return set(sheet.name)
        if (!(await modify(index, 'metadata', { name: name.trim(), custom: true }))) set(sheet.name)
      }}
    />
  )
}
function Flags({ sheet, change }) {
  const column = sheet.columns.indexOf('Flag')
  const selected = sheet.columnFilters?.[column]
  return sheet.flags.map((flag, i) => {
    const active = selected?.values.length === 1 && !selected.exclude && selected.values[0] === flag
    return (
      <button
        className={'pill flag-' + i}
        key={i}
        aria-pressed={active}
        onClick={() => {
          const columnFilters = { ...sheet.columnFilters }
          if (active) delete columnFilters[column]
          else columnFilters[column] = { values: [flag], exclude: false, groups: [] }
          change({ columnFilters, offset: 0 })
        }}
      >
        {number(sheet.counts[i])} {flag}
      </button>
    )
  })
}
function DownloadMenu({ sheet, perform }) {
  const [headers, set] = useState(false)
  useEffect(
    () => set(!!(sheet.flags || sheet.first || sheet.manual)),
    [sheet.first, sheet.manual, sheet.flags],
  )
  return (
    <Menu name="Download">
      <label>
        <input type="checkbox" checked={headers} onChange={(e) => set(e.target.checked)} />
        Include headers
      </label>
      {['csv', 'tsv', 'xlsx', 'ods'].map((format) => (
        <button
          key={format}
          onClick={() =>
            perform('Downloading', async () => {
              const handle = await showSaveFilePicker({
                suggestedName: sheet.name.replace(/[\\/:*?"<>|]/g, '-') + '.' + format,
              })
              await job({
                action: 'export',
                sheet,
                headers,
                handle,
                format,
                delimiter: format === 'csv' ? ',' : '\t',
              })
            })
          }
        >
          Download {format.toUpperCase()}
        </button>
      ))}
    </Menu>
  )
}
const statuses = ['missing', 'match', 'different']

function comparisonRows(marks, width, selected) {
  if (!selected?.length) return
  const rows = []
  for (let i = 0; i < marks?.length; i += width) {
    for (let j = 0; j < width; j++) {
      if (selected.includes(marks[i + j])) {
        rows.push(i / width + 1)
        break
      }
    }
  }
  return JSON.stringify(rows)
}

function Pane({
  index,
  sheet: source,
  selected,
  toggle,
  api,
  second,
  mode,
  onContentWidth,
  editing,
  marks,
  close,
  opening,
}) {
  const { modify, fail, workbook, perform } = api
  const comparison = React.useMemo(
    () => comparisonRows(marks, source.columns.length, selected),
    [marks, source.columns.length, selected],
  )
  const sheet = React.useMemo(
    () => (comparison ? { ...source, comparisonRows: comparison } : source),
    [source, comparison],
  )
  const [grid, show] = useState()
  // Keep the last preview until the saved table's first page is ready.
  const initial = React.useRef(opening)
  React.useLayoutEffect(() => {
    if (opening) initial.current = opening
  }, [opening])
  const pending = opening || initial.current
  const [contentWidth, setContentWidth] = useState()
  const measure = React.useCallback(
    (width) => {
      setContentWidth(width)
      onContentWidth?.(width)
    },
    [onContentWidth],
  )
  const change = (patch) => api.change(index, patch)
  const stacked = mode === 'tables' || mode === 'table-pair'
  const list = !stacked && sheet.columns.length === 1
  const result = !!sheet.flags
  const closeLabel =
    'Close ' + (index ? 'second ' : mode === 'single' ? '' : 'first ') + (list ? 'list' : 'table')
  const preview = pending?.grid || (result ? editing.preview : null)
  const stats = editing.index === index && editing.preview ? editing.preview.stats : sheet
  const duplicates = stats.unique < stats.values
  useEffect(() => {
    if (opening) return
    let live = true
    const timer = setTimeout(
      () => {
        job({ action: 'page', sheet })
          .then((data) => {
            if (!live) return
            if (sheet.offset && sheet.offset >= data.total) change({ offset: 0 })
            else {
              initial.current = null
              show({ ...data, sheet, mode })
            }
          })
          .catch((e) => {
            if (live) fail(e.message)
          })
      },
      sheet.filter ? 120 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [sheet, mode, !!opening])
  // Keep the loaded rows visible while the same input slides into its solo position.
  const moving = mode === 'single' && grid?.mode !== mode && grid?.sheet.id === sheet.id
  const open = (
    <button onClick={() => workbook(source)}>
      Open in Workbook <ArrowUpRight size={14} />
    </button>
  )
  return (
    <div
      className={'scratch-pane pane-' + index + (sheet.repeated ? ' repeated' : '')}
      style={stacked ? { '--pane-columns': sheet.columns.length } : undefined}
      role="region"
      aria-label={
        result
          ? 'Comparison'
          : stacked
            ? index
              ? 'Second table'
              : 'First table'
            : index
              ? 'Second list'
              : 'Pasted data'
      }
    >
      {pending ? (
        <>
          <div className="tools scratch-title">{pending.file.name}</div>
          <div className="tools scratch-actions">
            <Progress
              preview={pending}
              retry={() => modify(index, 'file', { file: pending.file })}
              close={() => api.closeImport(index)}
            />
          </div>
        </>
      ) : (
        <>
          <div className="tools scratch-title">
            {editing.index === index && editing.error && (
              <div className="scratch-toast" role="alert">
                {editing.error}
              </div>
            )}
            <Title {...{ sheet, index, modify }} />
            {api.route.page === 'Compare CSVs' && (
              <span className="row-count">{number(sheet.count)} rows</span>
            )}
            {stacked && (
              <label className="match-column">
                Match by
                <select
                  aria-label={index ? 'Second matching column' : 'First matching column'}
                  value={sheet.matchColumn ?? 0}
                  onChange={(e) => change({ matchColumn: Number(e.target.value) })}
                >
                  {sheet.columns.map((name, i) => (
                    <option key={i} value={i}>
                      {name === letter(i + 1) ? name : letter(i + 1) + ' · ' + name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!result && close && (
              <button
                className="close-comparison"
                disabled={!!api.busy}
                title={closeLabel}
                aria-label={closeLabel}
                {...editing.close(() => close(index))}
              >
                <CircleX size={19} />
              </button>
            )}
          </div>
          {!stacked && (
            <div className="tools scratch-counts">
              {result ? (
                <Flags sheet={preview ? { ...sheet, counts: preview.counts } : sheet} change={change} />
              ) : list ? (
                <>
                  <span className="pill neutral">
                    {number(stats.values)} {stats.values === 1 ? 'value' : 'values'}
                  </span>
                  {duplicates && (
                    <>
                      <button
                        className="pill neutral"
                        title="Show all repeated values"
                        aria-pressed={!!sheet.repeated}
                        onClick={() => change({ repeated: !sheet.repeated, offset: 0 })}
                      >
                        {number(stats.unique)} unique
                      </button>
                      <button onClick={() => modify(index, 'deduplicate')}>Deduplicate</button>
                    </>
                  )}
                </>
              ) : (
                <>
                  <span className="pill neutral">
                    {number(sheet.count)} rows · {sheet.columns.length} columns
                  </span>
                  <button onClick={() => modify(index, 'deduplicate')}>Deduplicate rows</button>
                </>
              )}
            </div>
          )}
          <div
            className="tools scratch-actions"
            style={{ maxWidth: mode !== 'compare' ? contentWidth : undefined }}
          >
            <input
              type="search"
              aria-label="Search rows"
              placeholder="Search rows"
              value={sheet.filter || ''}
              onChange={(e) => change({ filter: e.target.value, offset: 0 })}
            />
            <FilterTools {...{ sheet, change }} showEditor={false} />
            {mode === 'tables' && !index && (
              <div className="table-legend">
                {[1, 2, 0].map((code) => {
                  const status = statuses[code]
                  const label = status[0].toUpperCase() + status.slice(1)
                  return toggle ? (
                    <button
                      key={status}
                      data-status={status}
                      aria-pressed={selected.includes(code)}
                      disabled={!marks}
                      onClick={() => toggle(code)}
                    >
                      {label}
                    </button>
                  ) : (
                    <span key={status} data-status={status}>
                      {label}
                    </span>
                  )
                })}
              </div>
            )}
            <div className="scratch-menus">
              <DownloadMenu {...{ sheet, perform }} />
              <OptionsMenu name={result ? 'Comparison options' : list ? 'List options' : 'Table options'}>
                {open}
                {!result && (
                  <>
                    {!sheet.saved && (
                      <label>
                        <input
                          type="checkbox"
                          checked={!!sheet.first}
                          disabled={!sheet.first && !sheet.count}
                          onChange={() => modify(index, 'header')}
                        />{' '}
                        Use first row as headers
                      </label>
                    )}
                    {(mode === 'tables' || mode === 'compare') && (
                      <button onClick={() => second(index)}>Replace {stacked ? 'table' : 'list'}</button>
                    )}
                    {stacked && (
                      <button onClick={() => modify(index, 'deduplicate')}>Deduplicate rows</button>
                    )}
                  </>
                )}
              </OptionsMenu>
            </div>
          </div>
        </>
      )}
      {pending || grid?.sheet === sheet || moving ? (
        <Grid
          sheet={pending?.sheet || (preview ? { ...sheet, offset: preview.offset } : sheet)}
          grid={preview || grid}
          fail={fail}
          {...editing.controls(index)}
          cellStatus={
            marks
              ? (rid, col) => {
                  return statuses[marks[(rid - 1) * sheet.columns.length + col]]
                }
              : undefined
          }
          renderCell={
            result
              ? (value, col) =>
                  sheet.columns[col] === 'Flag' ? (
                    <span className={'pill flag-cell flag-' + sheet.flags.indexOf(value)}>{value}</span>
                  ) : (
                    value
                  )
              : null
          }
          fitContent={mode !== 'compare'}
          onContentWidth={measure}
          change={(_, patch) => change(patch)}
          mutate={(action, args) => modify(index, action, args)}
          renameColumns={(columns) => modify(index, 'metadata', { columns, manual: true })}
        />
      ) : (
        <div className="grid">
          <p>Loading…</p>
        </div>
      )}
    </div>
  )
}
function useTableComparison(tables, fail) {
  const [a, b] = tables
  // View changes (search, sort, paging) leave the underlying datasets intact.
  const inputs = React.useMemo(
    () => (tables.length === 2 && a && b ? tables : null),
    [tables.length, a?.id, a?.columns, a?.matchColumn, b?.id, b?.columns, b?.matchColumn],
  )
  const [result, setResult] = useState()
  useEffect(() => {
    if (!inputs) return setResult(undefined)
    let live = true
    job({ action: 'scratch', op: 'compareTables', inputs })
      .then((marks) => {
        if (live) setResult({ inputs, marks })
      })
      .catch((error) => {
        if (live) fail(error.message)
      })
    return () => {
      live = false
    }
  }, [inputs])
  return result?.inputs === inputs ? result.marks : null
}

function Tables({ api }) {
  const [target, second] = useState(null)
  const tables = api.entry.tables
  const table = tables[0].columns.length > 1 || tables.length === 2
  const marks = useTableComparison(tables, api.fail)
  const [selected, setSelected] = useState([])
  function toggle(code) {
    setSelected((old) => (old.includes(code) ? old.filter((item) => item !== code) : [...old, code]))
    tables.forEach((sheet, i) => {
      if (sheet.offset) api.change(i, { offset: 0 })
    })
  }
  useEffect(() => {
    if (tables.length !== 2) setSelected([])
  }, [tables.length])
  let mode = 'single'
  if (target !== null) mode = table ? 'table-pair' : 'pair'
  else if (tables.length > 1) mode = table ? 'tables' : 'compare'
  const editing = useListEditor(api, mode === 'compare')
  const morph = React.useRef()
  const layout = React.useRef()
  const offer = mode === 'single'
  const previous = React.useRef(mode)
  const [listWidth, setListWidth] = useState(280)
  const start = React.useRef()
  const survivor = React.useRef()
  function closePane(index) {
    survivor.current = layout.current.querySelector('.pane-' + (1 - index))?.getBoundingClientRect()
    return api.modify(index, 'close')
  }
  function closeSecond() {
    const right = layout.current.querySelector('.scratch-pane:last-child')
    if (tables.length === 1)
      morph.current = { rect: right?.querySelector('textarea')?.getBoundingClientRect() }
    start.current = right?.getBoundingClientRect().left
    second(null)
  }
  React.useLayoutEffect(() => {
    const node = layout.current
    const rect = survivor.current
    survivor.current = null
    if (rect && mode === 'single' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const pane = node.querySelector('.pane-0')
      const to = pane.getBoundingClientRect()
      const timing = { duration: 300, easing: 'cubic-bezier(.22,.75,.24,1)' }
      pane.animate(
        [{ transform: `translate(${rect.left - to.left}px, ${rect.top - to.top}px)` }, { transform: 'none' }],
        timing,
      )
      node.querySelector('.compare-offer').animate([{ opacity: 0 }, { opacity: 1 }], timing)
    }
    const from = morph.current?.rect
    const label = morph.current?.label
    morph.current = null
    const destination = node.querySelector(mode === 'single' ? '.compare-offer' : '.scratch-second textarea')
    if (from && destination && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const to = destination.getBoundingClientRect()
      const timing = { duration: 300, easing: 'cubic-bezier(.22,.75,.24,1)' }
      const style = getComputedStyle(destination)
      const shift = new DOMMatrix(style.transform === 'none' ? undefined : style.transform)
      const dx = from.left - to.left + shift.e
      const dy = from.top - to.top + shift.f
      destination.animate(
        [
          {
            transform:
              'translate(' +
              dx +
              'px,' +
              dy +
              'px) scale(' +
              from.width / to.width +
              ',' +
              from.height / to.height +
              ')',
            transformOrigin: 'top left',
            borderRadius: mode === 'single' ? '8px' : '18px',
            color: 'transparent',
            backgroundColor: 'var(--inset)',
          },
          {
            transform: style.transform,
            transformOrigin: 'top left',
            borderRadius: style.borderRadius,
            color: style.color,
            backgroundColor: style.backgroundColor,
          },
        ],
        timing,
      )
      if (mode === 'pair')
        node.querySelector('.scratch-second .tools').animate([{ opacity: 0 }, { opacity: 1 }], timing)
    }
    if (label && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const origin = node.getBoundingClientRect()
      Object.assign(label.style, {
        position: 'absolute',
        left: from.left - origin.left + 'px',
        top: from.top - origin.top + 'px',
        width: from.width + 'px',
        height: from.height + 'px',
        minHeight: '0',
        transform: 'none',
        pointerEvents: 'none',
        background: 'transparent',
        gridArea: 'auto',
        zIndex: 4,
      })
      label.inert = true
      label.classList.replace('compare-offer', 'offer-label')
      node.insertBefore(label, node.lastElementChild)
      const fade = label.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.9)' }], {
        duration: 130,
        fill: 'forwards',
      })
      fade.onfinish = () => label.remove()
    }
    const animate = previous.current === 'pair' && mode === 'compare'
    previous.current = mode
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const right = node.querySelector('.pane-1')
    const result = node.querySelector('.pane-2')
    if (!right || !result) return
    if (getComputedStyle(node).display === 'grid') {
      if (Number.isFinite(start.current))
        right.animate(
          [
            { transform: 'translateX(' + (start.current - right.getBoundingClientRect().left) + 'px)' },
            { transform: 'none' },
          ],
          { duration: 300, easing: 'ease-out' },
        )
      result.animate(
        [
          { opacity: 0, clipPath: 'inset(0 100% 0 0)' },
          { opacity: 1, clipPath: 'inset(0)' },
        ],
        { duration: 300, easing: 'ease-out' },
      )
    } else result.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 })
  }, [mode])
  const pane = (i) =>
    target === i ? (
      <Second
        table={table}
        promote={table && tables.length === 1 && !tables[0].first && !tables[0].manual && tables[0].count > 0}
        key={'paste' + i}
        index={i}
        close={closeSecond}
        modify={api.modify}
        savedTables={api.savedTables}
        busy={api.busy}
      />
    ) : (
      <Pane
        key={tables[i].id}
        close={target === null ? closePane : null}
        index={i}
        marks={mode === 'tables' ? marks?.[i] : null}
        selected={mode === 'tables' ? selected : undefined}
        toggle={toggle}
        sheet={tables[i]}
        onContentWidth={table && !offer ? undefined : setListWidth}
        {...{ api, second, mode, editing }}
      />
    )
  return (
    <div
      ref={layout}
      style={{
        '--list-width': listWidth + 'px',
        '--max-columns': Math.max(...tables.map((sheet) => sheet.columns.length)),
      }}
      className={'scratch-layout ' + mode + (offer ? (table ? ' table-offer' : ' offer') : '')}
    >
      {pane(0)}
      {offer && (
        <button
          className="compare-offer"
          onClick={(e) => {
            morph.current = {
              rect: e.currentTarget.getBoundingClientRect(),
              label: e.currentTarget.cloneNode(true),
            }
            second(1)
          }}
        >
          <span aria-hidden="true">+</span>Compare {table ? 'tables' : 'lists'}
        </button>
      )}
      {mode === 'compare' && pane(2)}
      {mode !== 'single' && pane(1)}
    </div>
  )
}
function HistoryButtons({ undo, redo, busy, step }) {
  return (
    <>
      {' '}
      <button title="Undo" aria-label="Undo" disabled={!undo || !!busy} onClick={() => step('undo')}>
        <Undo2 size={16} />
      </button>
      <button title="Redo" aria-label="Redo" disabled={!redo || !!busy} onClick={() => step('redo')}>
        <Redo2 size={16} />
      </button>
    </>
  )
}
export default function Scratchpad(api) {
  const { entry, history, route, navigate, step, undo, notice, busy, paste } = api
  const log = route.tab === 'History'
  return (
    <div className="wf scratch">
      <nav className="wf-tabs" aria-label="Scratchpad">
        <button aria-pressed={!log} onClick={() => navigate({ page, entry: route.entry || history[0]?.id })}>
          Scratchpad
        </button>
        <button
          aria-pressed={log}
          onClick={() => navigate({ page, tab: 'History', entry: route.entry || entry?.id })}
        >
          History ({history.length})
        </button>
        {!log && entry && (
          <>
            <HistoryButtons {...api} />
          </>
        )}
      </nav>
      {log ? (
        <History {...api} />
      ) : entry ? (
        <Tables api={api} key={entry.id} />
      ) : (
        <div className="scratch-empty">
          <ClipboardPaste size={36} strokeWidth={1.4} />
          <h3>Paste a table</h3>
          <p>
            Copy cells from Excel, Google Sheets or DartTables and press{' '}
            <kbd>{navigator.platform.includes('Mac') ? '⌘V' : 'Ctrl+V'}</kbd> anywhere outside a text field.
          </p>
          <button className="primary" onClick={() => paste(() => navigator.clipboard.readText())}>
            Paste
          </button>
          <p className="muted">
            The latest 20 entries stay in this browser until you delete them or newer pastes replace them.
          </p>
        </div>
      )}
      {!log && notice && undo && (
        <div className="scratch-toast tools" role="status">
          {notice}
          <button disabled={!!busy} onClick={() => step('undo')}>
            Undo
          </button>
        </div>
      )}
    </div>
  )
}

function ComparisonSlot({ api, index, load, cancel }) {
  const label = index ? 'Second table' : 'First table'
  const { busy, savedTables, fail } = api
  if (api.imports[index])
    return (
      <div className="scratch-pane">
        <Progress preview={api.imports[index]} />
      </div>
    )
  function upload(files) {
    if (files.length !== 1 || !/\.(csv|tsv)$/i.test(files[0].name))
      return fail('Choose one CSV or TSV file per table.')
    load(index, 'file', { file: files[0] })
  }
  return (
    <div
      className="paired-slot scratch-pane csv-slot"
      tabIndex={0}
      role="group"
      aria-label={label}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        upload(e.dataTransfer.files)
      }}
      onPaste={(e) => {
        const text = e.clipboardData.getData('text/plain')
        if (text.trim()) {
          e.preventDefault()
          load(index, 'paste', { text })
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget || e.target.matches('strong,span')) e.currentTarget.focus()
      }}
    >
      <strong>{label}</strong>
      <SavedTable
        label={'Use saved table for ' + label.toLowerCase()}
        savedTables={savedTables}
        busy={busy}
        onSelect={(sheet) => load(index, 'saved', { inputs: [sheet] })}
      />
      <span className="muted">Drop a CSV here or paste cells</span>
      <div className="tools">
        <label className="wf-upload">
          Choose file
          <input
            type="file"
            accept=".csv,.tsv"
            aria-label={'Upload ' + label.toLowerCase()}
            disabled={!!busy}
            onChange={(e) => {
              if (e.target.files.length) upload(e.target.files)
              e.target.value = ''
            }}
          />
        </label>
        <button
          disabled={!!busy}
          onClick={async () => {
            try {
              load(index, 'paste', { text: await navigator.clipboard.readText() })
            } catch {
              fail('Click the drop field and paste with your keyboard.')
            }
          }}
        >
          Paste
        </button>
        {cancel && (
          <button disabled={!!busy} onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  )
}

export function CompareCSVs(api) {
  const { imports } = api
  const tables = api.entry.tables.map((sheet, i) => (imports[i] ? imports[i].sheet : sheet))
  const [target, replace] = useState(null)
  const editing = useListEditor(api, false)
  const full = !imports.some(Boolean) && tables.every(Boolean) && target === null
  const marks = useTableComparison(full ? tables : [], api.fail)
  async function load(index, op, params) {
    if (op === 'file') replace(null)
    if (await api.modify(index, op, { ...params, table: true, headers: true })) replace(null)
  }
  useEffect(() => {
    function paste(e) {
      const index = target ?? tables.findIndex((t) => !t)
      if (index < 0) return
      const text = readPaste(e)
      if (text) load(index, 'paste', { text })
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  })
  return (
    <div className="wf scratch">
      <nav className="wf-tabs" aria-label="Compare CSVs">
        <span className="muted">First row used as headers · Change in Table options</span>
        <HistoryButtons {...api} />
      </nav>
      <div
        className={'scratch-layout csv-layout ' + (full ? 'tables' : 'table-pair')}
        style={{ '--max-columns': Math.max(1, ...tables.map((t) => t?.columns.length || 0)) }}
      >
        {tables.map((sheet, index) =>
          sheet && index !== target ? (
            <Pane
              key={sheet.id}
              api={api}
              sheet={sheet}
              index={index}
              opening={imports[index]}
              mode={full ? 'tables' : 'table-pair'}
              marks={full ? marks?.[index] : null}
              editing={editing}
              close={target === null ? (i) => api.modify(i, 'close') : null}
              second={replace}
            />
          ) : (
            <ComparisonSlot
              key={index}
              {...{ api, index, load }}
              cancel={sheet ? () => replace(null) : null}
            />
          ),
        )}
      </div>
    </div>
  )
}
