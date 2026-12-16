import { arrange, physical } from './columns.js'
import { useReorder } from './useReorder.js'
import { useSelection } from './Selection.jsx'
import { writeCopy } from './range.js'
import { rangeText } from './range.js'
import { useRange } from './useRange.js'
import { sortKey, compareKeys, matches } from './filters.js'
import { FilterTools, FilterHeader } from './Filters.jsx'
import React, { useState, useMemo } from 'react'
import { lines, compareLists, dropDuplicates } from './lists.js'

function Copy({ children, values }) {
  const { notify } = useSelection()
  const [message, setMessage] = useState('')
  function copy() {
    setMessage('')
    writeCopy(() => ({ text: values.join('\n'), count: values.length }), setMessage, notify)
  }
  return (
    <button disabled={!values.length} onClick={copy} aria-live="polite">
      {message || children}
    </button>
  )
}

function useListFilters(rows, heading, label, valueHeading = 'Value') {
  const [state, set] = useState({})
  const sheet = useMemo(
    () => ({ columns: [valueHeading, heading], ...(state.rows === rows ? state.patch : {}) }),
    [state, rows, heading, valueHeading],
  )
  const cells = useMemo(
    () =>
      rows.map((row) => (sheet.columnOrder?.[0] === 1 ? [label(row), row.value] : [row.value, label(row)])),
    [rows, label, sheet.columnOrder],
  )
  const filtered = useMemo(() => {
    const test = matches(sheet)
    const indices = cells.flatMap((row, i) => (test(row) ? [i] : []))
    if (sheet.sort != null) {
      const keys = cells.map((row) => sortKey(row[sheet.sort], sheet.numericSort))
      indices.sort((a, b) => compareKeys(keys[a], keys[b], sheet.desc))
    }
    return indices.map((i) => rows[i])
  }, [rows, sheet, cells])
  return { sheet, rows: filtered, cells, change: (patch) => set({ rows, patch: { ...sheet, ...patch } }) }
}
const missingFlag = (name) => 'Not in ' + name
const membership = ({ missing }) => (missing.length ? missing.map(missingFlag).join(', ') : 'In all')
const frequency = (row) => String(row.count)
function Results({ rows, sheet, cells, change, render }) {
  const [limit, setLimit] = useState(500)
  const [error, fail] = useState('')
  const reorder = useReorder((from, to) => change(arrange(sheet, from, to)))
  const range = useRange(
    rows,
    Math.min(limit, rows.length),
    2,
    (a, b) =>
      physical(sheet, b) ? (rows[a].missing ? membership(rows[a]) : frequency(rows[a])) : rows[a].value,
    fail,
  )
  return (
    <>
      {error && <p role="alert">{error}</p>}
      <div className="list-results" {...range.container}>
        <table>
          <thead>
            <tr>
              <th aria-label="Row" />
              {sheet.columns.map((_, i) => (
                <th key={i} {...reorder(i)} aria-selected={range.selectedColumn(i)}>
                  <FilterHeader
                    selectColumn={range.selectColumn}
                    loadColumn={() =>
                      rows.length
                        ? rangeText([0, i, rows.length - 1, i], (r) =>
                            physical(sheet, i)
                              ? rows[r].missing
                                ? membership(rows[r])
                                : frequency(rows[r])
                              : rows[r].value,
                          )
                        : ''
                    }
                    {...{ sheet, change }}
                    rows={cells}
                    column={i}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((row, index) => (
              <tr key={index}>
                <td {...range.rowNumber(index)}>{index + 1}</td>
                {sheet.columns.map((_, i) => (
                  <td key={i} {...range.cell(index, i)}>
                    {physical(sheet, i) ? render(row) : row.value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > limit && (
          <button onClick={() => setLimit(limit + 500)}>
            Show more ({limit} of {rows.length})
          </button>
        )}
      </div>
    </>
  )
}

const maxLists = 5
const blankList = { name: '', text: '' }
export function CompareLists() {
  const [inputs, setInputs] = useState([blankList, blankList])
  const [deduplicate, setDeduplicate] = useState(true)
  const [compared, setCompared] = useState(false)
  const lists = useMemo(
    () =>
      inputs.map(({ name, text }, i) => ({
        name: name.trim() || 'List ' + (i + 1),
        values: lines(text),
      })),
    [inputs],
  )
  const ready = lists.every((list) => list.values.length)
  const rows = useMemo(
    () => (compared && ready ? compareLists(lists, deduplicate) : []),
    [compared, ready, lists, deduplicate],
  )
  const filtered = useListFilters(rows, 'In lists', membership)
  function edit(index, patch) {
    setInputs(inputs.map((input, i) => (i === index ? { ...input, ...patch } : input)))
  }
  return (
    <div className="list-tool">
      <div className="muted">Paste 2 to {maxLists} lists and see what each one is missing.</div>
      <section>
        <div className="list-inputs">
          {inputs.map(({ name, text }, i) => (
            <div className="list-input" key={i}>
              <div className="tools">
                <input
                  aria-label={'List ' + (i + 1) + ' name'}
                  placeholder={'List ' + (i + 1)}
                  value={name}
                  onChange={(e) => edit(i, { name: e.target.value })}
                />
                {inputs.length > 2 && (
                  <button
                    aria-label={'Remove ' + lists[i].name}
                    onClick={() => setInputs(inputs.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                )}
              </div>
              <textarea
                aria-label={'List ' + (i + 1) + ' values'}
                placeholder="One value per line"
                value={text}
                onChange={(e) => edit(i, { text: e.target.value })}
              />
              <span className="pill neutral muted">{lists[i].values.length} values</span>
            </div>
          ))}
          <button
            className="add-list"
            aria-label="Add list"
            title={inputs.length === maxLists ? 'Maximum of five lists' : 'Add list'}
            disabled={inputs.length === maxLists}
            onClick={() => setInputs([...inputs, blankList])}
          >
            +
          </button>
        </div>
        <div className="tools">
          <button className="primary" disabled={!ready} onClick={() => setCompared(true)}>
            Compare
          </button>
          <label>
            <input type="checkbox" checked={deduplicate} onChange={(e) => setDeduplicate(e.target.checked)} />{' '}
            Drop duplicates in each list
          </label>
          <button
            className="list-clear"
            onClick={() => {
              setInputs([blankList, blankList])
              setCompared(false)
            }}
          >
            Clear
          </button>
        </div>
      </section>
      {rows.length > 0 && (
        <>
          <div className="tools">
            <span className="muted">
              {lists.length} lists · {rows.length} values · {rows.filter((row) => !row.missing.length).length}{' '}
              in all
            </span>
            <Copy values={filtered.rows.map((row) => row.value)}>Copy values</Copy>
          </div>
          <FilterTools {...filtered} total={filtered.rows.length} />
          <Results
            {...filtered}
            render={({ missing }) =>
              missing.length ? (
                <span className="list-flags">
                  {missing.map((name, i) => (
                    <span className="pill problem" key={i}>
                      {missingFlag(name)}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="pill good">In all</span>
              )
            }
          />
        </>
      )}
    </div>
  )
}

export function DropDuplicates() {
  const [text, setText] = useState('')
  const [ignoreCase, setIgnoreCase] = useState(true)
  const { rows, removed } = useMemo(() => dropDuplicates(text, ignoreCase), [text, ignoreCase])
  const filtered = useListFilters(rows, 'Times seen', frequency, 'Unique values')
  return (
    <div className="list-tool">
      <div className="muted">Paste a list and get each value once, in the order it first appears.</div>
      <section>
        <div className="tools">
          <span>
            {rows.length + removed.length} in → <strong>{rows.length} unique</strong> · {removed.length}{' '}
            removed
          </span>
          <label>
            <input type="checkbox" checked={ignoreCase} onChange={(e) => setIgnoreCase(e.target.checked)} />{' '}
            Ignore upper/lower case
          </label>
          <FilterTools {...filtered} total={filtered.rows.length} />
          <Copy values={filtered.rows.map((row) => row.value)}>Copy unique</Copy>
          <Copy values={removed}>Copy removed duplicates</Copy>
          <button className="list-clear" onClick={() => setText('')}>
            Clear
          </button>
        </div>
        <div className="duplicate-panes">
          <textarea
            aria-label="List values"
            placeholder="One value per line"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Results {...filtered} render={(row) => row.count} />
        </div>
        <div className="muted">
          Spaces around values and blank lines are ignored. “-” and “_” count as the same.
        </div>
      </section>
    </div>
  )
}
