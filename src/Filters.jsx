import { Check, ChevronDown, ArrowUp, ArrowDown, Funnel } from 'lucide-react'
import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { job } from './jobs.js'
import { hasFilters, expression, invalid, operators, unary, pageSize, listValues } from './filters.js'

const empty = { values: [], exclude: false, groups: [] }
function Connector({ or, toggle }) {
  const word = or ? 'OR' : 'AND'
  return (
    <button className="connector" aria-label={word + ' — switch to ' + (or ? 'AND' : 'OR')} onClick={toggle}>
      <span>{or ? '||' : '&'}</span>
      <span>{word}</span>
    </button>
  )
}
const replace = (items, index, patch) => items.map((item, i) => (i === index ? { ...item, ...patch } : item))
const remove = (items, index) => items.filter((_, i) => i !== index)
function Conditions({ groups, set, columns, preview }) {
  const rule = () => ({ op: 'contains', value: '', or: false, column: columns ? 0 : undefined })
  return (
    <>
      <strong>Conditions</strong>
      {groups.map(({ rules, or }, i) => {
        const update = (next) => set(next.length ? replace(groups, i, { rules: next }) : remove(groups, i))
        return (
          <React.Fragment key={i}>
            {i > 0 && <Connector or={or} toggle={() => set(replace(groups, i, { or: !or }))} />}
            <div className="rule-group">
              {rules.map(({ op, value, or, column }, j) => {
                const change = (patch) => update(replace(rules, j, patch))
                return (
                  <React.Fragment key={j}>
                    {j > 0 && <Connector or={or} toggle={() => change({ or: !or })} />}
                    <div className="rule">
                      {columns && (
                        <select
                          aria-label="Column"
                          value={column}
                          onChange={(e) => change({ column: Number(e.target.value) })}
                        >
                          {columns.map((name, k) => (
                            <option key={k} value={k}>
                              {name}
                            </option>
                          ))}
                        </select>
                      )}
                      <select
                        aria-label="Operator"
                        value={op}
                        onChange={(e) => change({ op: e.target.value })}
                      >
                        {operators.map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                      {!unary(op) && (
                        <input
                          aria-label="Condition value"
                          placeholder="Value"
                          value={value}
                          onChange={(e) => change({ value: e.target.value })}
                        />
                      )}
                      <button aria-label="Remove condition" onClick={() => update(remove(rules, j))}>
                        ×
                      </button>
                    </div>
                  </React.Fragment>
                )
              })}
              <div className="filter-line">
                <button onClick={() => update([...rules, rule()])}>+ Add condition</button>
                {rules.length > 1 && <button onClick={() => update([])}>Remove group</button>}
              </div>
            </div>
          </React.Fragment>
        )
      })}
      <button onClick={() => set([...groups, { rules: [rule()], or: false }])}>
        {groups.length ? '+ Add group' : '+ Add condition'}
      </button>
      {preview.length > 0 && (
        <div className="preview">
          {expression(
            preview,
            ({ op, value, column }) =>
              (columns ? columns[column] + ' ' : '') + op + (unary(op) ? '' : ' ' + JSON.stringify(value)),
            (op, items) => '(' + items.join(' ' + op + ' ') + ')',
          )}
        </div>
      )}
    </>
  )
}

function ColorChoices({ rows, column, selected = [], update }) {
  const [colors, show] = useState([])
  const [error, fail] = useState('')
  useEffect(() => {
    let live = true
    rows.colorsFor(column).then(
      (items) => {
        if (live) show(items)
      },
      (e) => {
        if (live) fail(e.message)
      },
    )
    return () => {
      live = false
    }
  }, [rows, column])
  if (error) return <small role="alert">{error}</small>
  if (!colors.length) return null
  return (
    <>
      <strong>Cell color</strong>
      <div className="filter-line color-choices">
        {[...colors, ''].map((color) => {
          const checked = selected.includes(color)
          return (
            <button
              key={color}
              aria-label={color || 'No color'}
              title={color || 'No color'}
              aria-pressed={checked}
              style={{ backgroundColor: rows.swatch(color) }}
              onClick={() =>
                update({ colors: checked ? selected.filter((v) => v !== color) : [...selected, color] })
              }
            >
              {checked && <Check size={17} strokeWidth={3} />}
            </button>
          )
        })}
      </div>
      <hr />
    </>
  )
}

function Checklist({ sheet, column, rows, draft, update, setBusy }) {
  const [input, find] = useState(''),
    [exact, setExact] = useState(false),
    search = useMemo(() => (exact && typeof input === 'string' && input ? [input] : input), [exact, input]),
    [limit, more] = useState(pageSize),
    [result, show] = useState(null),
    [error, fail] = useState('')
  const { values, exclude } = draft
  const cached = useRef(null)
  const choices = useMemo(() => new Set(values), [values])
  const load = async (max, after, signal) =>
    rows?.valuesFor
      ? rows.valuesFor(column, search, max)
      : rows
        ? listValues(sheet, rows, column, search, max)
        : job({ action: 'values', sheet, column, search, limit: max, after }, undefined, signal)
  useEffect(() => {
    const controller = new AbortController()
    const previous =
      !rows && result?.length === limit - pageSize + 1 && limit > pageSize ? result.slice(0, -1) : []
    fail('')
    const refinement =
      cached.current?.sheet === sheet &&
      cached.current?.column === column &&
      typeof search === 'string' &&
      search.toLowerCase().startsWith(cached.current.needle)
    const timer = setTimeout(
      () =>
        load(limit + 1 - previous.length, previous.at(-1)?.[0], controller.signal).then(
          (data) => {
            if (controller.signal.aborted) return
            if (!rows && typeof search === 'string' && !previous.length && data.length <= pageSize) {
              cached.current = { sheet, column, needle: search.toLowerCase() }
            }
            show(previous.concat(data))
          },
          (e) => {
            if (!controller.signal.aborted) fail(e.message)
          },
        ),
      search.length && !refinement && !Array.isArray(search) ? 140 : 0,
    )
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [search, limit, sheet, column, rows])
  function query(value) {
    find(value)
    more(pageSize)
    show(null)
  }
  function mark(items, on) {
    const next = new Set(values)
    for (const [v] of items)
      if (on !== exclude) next.add(v)
      else next.delete(v)
    update({ values: [...next] })
  }
  async function bulk(on) {
    if (!search.length && !on) {
      update({ exclude: false, values: [] })
      return
    }
    if (
      !search.length &&
      on &&
      !sheet.tableFilter?.length &&
      !sheet.related &&
      !sheet.filter &&
      !sheet.comparisonRows &&
      !Object.keys(sheet.columnFilters || {}).some((k) => Number(k) !== column)
    ) {
      update({ exclude: true, values: [] })
      return
    }
    setBusy(true)
    try {
      mark(await load(), on)
    } catch (e) {
      fail(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {rows?.colorsFor && <ColorChoices {...{ rows, column, update }} selected={draft.colors} />}
      <div className="filter-line">
        <input
          type="search"
          aria-label="Search values"
          placeholder="Search values, or paste a list"
          value={Array.isArray(input) ? input.join(', ') : input}
          onChange={(e) => query(e.target.value)}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text')
            if (/[\t\n\r]/.test(text)) {
              e.preventDefault()
              query([...new Set(text.replace(/\r?\n$/, '').split(/\r\n|[\r\n\t]/))])
            }
          }}
        />
        {!rows && (
          <button
            type="button"
            className="exact-search"
            title="Match the entire value, including capitalization"
            aria-pressed={exact || Array.isArray(input)}
            disabled={Array.isArray(input)}
            onClick={() => {
              setExact(!exact)
              if (input) query(input)
            }}
          >
            Exact
          </button>
        )}
      </div>
      <div className="filter-line">
        <button onClick={() => bulk(true)}>All</button>
        <button onClick={() => bulk(false)}>None</button>
        <button onClick={() => update({ exclude: !exclude })}>Invert</button>
        <small>
          {exclude
            ? values.length
              ? values.length + ' excluded'
              : 'All selected'
            : values.length + ' selected'}
        </small>
      </div>
      <div className="choices" key={JSON.stringify(search)}>
        {error ? (
          <div role="alert">{error}</div>
        ) : !result ? (
          'Loading values…'
        ) : !result.length ? (
          'No matching values'
        ) : (
          result.slice(0, limit).map(([v, n]) => (
            <label key={v}>
              <input
                type="checkbox"
                aria-label={v || '(Blanks)'}
                checked={choices.has(v) !== exclude}
                onChange={(e) => mark([[v]], e.target.checked)}
              />
              <span title={v}>{v || '(Blanks)'}</span>
              <small>{n.toLocaleString()}</small>
            </label>
          ))
        )}
        {result?.length > limit && <button onClick={() => more(limit + pageSize)}>Show more values</button>}
      </div>
      <hr />
    </>
  )
}

function usePlacement(dialog, anchor, table) {
  useLayoutEffect(() => {
    const box = dialog.current
    box.showModal()
    function place() {
      const rect = anchor.getBoundingClientRect()
      box.style.left =
        Math.max(
          8,
          Math.min(innerWidth - box.offsetWidth - 8, table ? rect.left : rect.right - box.offsetWidth),
        ) + 'px'
      box.style.top = Math.max(8, Math.min(innerHeight - box.offsetHeight - 8, rect.bottom + 4)) + 'px'
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(box)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      box.close()
    }
  }, [anchor, table])
}

function Editor({ sheet, rows, column, anchor, close, apply }) {
  const dialog = useRef(null)
  const table = column === undefined
  const [draft, set] = useState(() =>
    table ? { ...empty, groups: sheet.tableFilter || [] } : sheet.columnFilters?.[column] || empty,
  )
  const [busy, setBusy] = useState(false)
  const update = (patch) => set((old) => ({ ...old, ...patch }))
  const [error, fail] = useState('')
  const preview = draft.groups
    .map((group) => ({ ...group, rules: group.rules.filter((rule) => !invalid(rule)) }))
    .filter((group) => group.rules.length)
  async function commit() {
    setBusy(true)
    try {
      let next = { ...draft, groups: preview }
      // An inverted checklist with every value unchecked also means no restriction.
      // Check the full column so other active filters cannot erase an exclusion.
      if (draft.exclude && draft.values.length) {
        const excluded = new Set(draft.values)
        const remaining = rows?.hasChoice
          ? await rows.hasChoice(column, draft.values)
          : rows
            ? rows.some((row) => !excluded.has(row[column]))
            : await job({ action: 'hasChoice', sheet, column, values: draft.values })
        if (!remaining) next = { ...next, values: [], exclude: false }
      }
      if (!dialog.current?.open) return
      apply(next)
      close()
    } catch (e) {
      fail(e.message)
      setBusy(false)
    }
  }
  usePlacement(dialog, anchor, table)
  return createPortal(
    <dialog
      ref={dialog}
      className={table ? 'filter-editor table-filter' : 'filter-editor'}
      aria-label={table ? 'Filter table' : 'Filter ' + sheet.columns[column]}
      onCancel={close}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
        }
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <fieldset disabled={busy}>
        <div className="filter-body">
          {table ? (
            <div className="filter-title">Filter table</div>
          ) : (
            <Checklist {...{ sheet, rows, column, draft, update, setBusy }} />
          )}
          <Conditions
            columns={table ? sheet.columns : undefined}
            groups={draft.groups}
            preview={preview}
            set={(groups) => update({ groups })}
          />
        </div>
        {error && <small role="alert">{error}</small>}
        <div className="filter-line actions">
          <button onClick={() => set(empty)}>Clear</button>
          <button className="primary" onClick={commit}>
            Apply
          </button>
        </div>
      </fieldset>
    </dialog>,
    document.querySelector('.app'),
  )
}
const sorts = [
  ['Sort A → Z', false, false],
  ['Sort Z → A', true, false],
  ['Sort 0 → 9', false, true],
]

export const MakeList = React.createContext(null)
// Release the viewer between ranges so opening a filter never waits for a
// full-column separator scan. Row IDs can be sparse in snapshots.
async function separatorFor(sheet, column, signal) {
  let start = 0,
    found = null
  while (true) {
    const { value, end, last } = await job({ action: 'separator', sheet, column, start }, undefined, signal)
    if (value === '-') return value
    if (value) found = value
    if (end >= last) return found
    start = end
  }
}
function ColumnMenu({ anchor, close, filter, sheet, column, change, loadColumn, rows, replaceHyphens }) {
  const [separator, setSeparator] = useState(undefined)
  const editable = !!replaceHyphens
  useEffect(() => {
    if (!editable) return
    const controller = new AbortController()
    const timer = setTimeout(
      () => {
        const check = rows?.separatorFor
          ? rows.separatorFor(column)
          : separatorFor(sheet, column, controller.signal)
        check.then(
          (value) => {
            if (!controller.signal.aborted) setSeparator(value)
          },
          () => {
            if (!controller.signal.aborted) setSeparator('error')
          },
        )
      },
      !rows && sheet.count >= 50000 ? 350 : 0,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [editable, sheet, column, rows])
  const makeList = React.useContext(MakeList)
  const dialog = useRef(null)
  usePlacement(dialog, anchor, false)
  function sort(index, desc = false, numericSort = false) {
    close()
    change({ sort: index, desc, numericSort, offset: 0 })
  }
  return createPortal(
    <dialog
      ref={dialog}
      className="filter-editor column-menu"
      aria-label="Column options"
      aria-busy={editable && separator === undefined}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div>
        {sorts.map(([name, desc, numeric]) => (
          <button
            key={name}
            aria-pressed={sheet.sort === column && !!sheet.desc === desc && !!sheet.numericSort === numeric}
            onClick={() => sort(column, desc, numeric)}
          >
            {desc ? <ArrowDown size={15} /> : <ArrowUp size={15} />} {name}
          </button>
        ))}
        {sheet.sort === column && !sheet.workbook && <button onClick={() => sort(null)}>Clear sort</button>}
        <hr />
        <button onClick={filter}>
          <Funnel size={15} /> Filter…
        </button>
        {makeList && (
          <button
            onClick={() => {
              close()
              makeList(
                loadColumn || (() => job({ action: 'column', sheet, column })),
                sheet.columns[column],
                column,
              )
            }}
          >
            Make list
          </button>
        )}
        {editable && separator && (
          <button
            disabled={separator !== '-'}
            title={
              separator === 'error'
                ? 'Could not check this column'
                : separator === '_'
                  ? 'No hyphens to replace'
                  : 'Replace every hyphen in matching rows'
            }
            onClick={() => {
              close()
              replaceHyphens()
            }}
          >
            Hyphens to underscores
          </button>
        )}
      </div>
    </dialog>,
    document.querySelector('.app'),
  )
}

export function FilterHeader({
  sheet,
  rows,
  column,
  change,
  selectColumn,
  loadColumn,
  onRename,
  replaceHyphens,
}) {
  const [anchor, open] = useState(null)
  const [editing, edit] = useState(false)
  function close() {
    open(null)
    edit(false)
  }
  function apply(draft) {
    const columnFilters = { ...sheet.columnFilters }
    if (draft.values.length || draft.exclude || draft.groups.length || draft.colors?.length)
      columnFilters[column] = draft
    else delete columnFilters[column]
    change({ columnFilters, offset: 0 })
  }
  const name = sheet.columns[column]
  const title = 'Column options for ' + name
  return (
    <div className="filter-header">
      <button
        className="column-label"
        title={'Select column ' + name}
        aria-keyshortcuts={onRename ? 'F2' : undefined}
        onDoubleClick={onRename ? () => onRename(column) : undefined}
        onKeyDown={
          onRename
            ? (e) => {
                if (e.key === 'F2') {
                  e.preventDefault()
                  onRename(column)
                }
              }
            : undefined
        }
        onClick={(e) => selectColumn(column, e)}
      >
        {name}
        {sheet.sort === column && <span aria-hidden="true">{sheet.desc ? ' ↓' : ' ↑'}</span>}
      </button>
      <button
        disabled={sheet.preview}
        aria-label={title}
        title={title}
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        className={sheet.columnFilters?.[column] ? 'filtered' : ''}
        onClick={(e) => open(e.currentTarget)}
      >
        <ChevronDown size={15} />
      </button>
      {anchor &&
        (editing ? (
          <Editor {...{ sheet, rows, column, anchor, apply, close }} />
        ) : (
          <ColumnMenu
            {...{ anchor, close, sheet, column, change, loadColumn, rows, replaceHyphens }}
            filter={() => edit(true)}
          />
        ))}
    </div>
  )
}
export function FilterTools({ sheet, total, change, showEditor = true, disabled = false }) {
  const [anchor, open] = useState(null)
  const active = !!sheet.tableFilter?.length
  return (
    <div className="filter-tools" inert={disabled}>
      {showEditor && (
        <button
          aria-haspopup="dialog"
          aria-expanded={!!anchor}
          aria-pressed={active}
          onClick={(e) => open(e.currentTarget)}
        >
          Filter
        </button>
      )}
      {hasFilters(sheet) && (
        <>
          {total != null && (
            <span>
              {total.toLocaleString()} matching {total === 1 && sheet.workbook ? 'row' : 'rows'}
            </span>
          )}
          <button
            onClick={() =>
              change({
                tableFilter: [],
                columnFilters: {},
                filter: '',
                offset: 0,
                ...(sheet.repeated ? { repeated: false } : {}),
              })
            }
          >
            Clear all filters
          </button>
        </>
      )}
      {anchor && (
        <Editor
          {...{ sheet, anchor }}
          apply={({ groups }) => change({ tableFilter: groups, offset: 0 })}
          close={() => open(null)}
        />
      )}
    </div>
  )
}
