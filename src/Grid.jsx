import { arrange } from './columns.js'
import { useReorder } from './useReorder.js'
import { labels } from './data.js'
import { useRange } from './useRange.js'
import { FilterHeader } from './Filters.jsx'
import React, { useState, useLayoutEffect } from 'react'

// View-only state stays per sheet and does not write the workspace on every scroll.
const positions = new Map()
export function forgetSheet(id) {
  positions.delete(id)
}
export default function Grid({
  sheet,
  grid,
  change,
  mutate,
  fail,
  renameColumns,
  renderCell,
  cellStatus,
  bottom,
  editor,
  resizable = false,
  fitContent = false,
  onContentWidth,
}) {
  const { id, offset = 0 } = sheet
  const view = JSON.stringify([
    offset,
    sheet.sort,
    sheet.desc,
    sheet.numericSort,
    sheet.filter,
    sheet.comparisonRows,
    sheet.columnFilters,
    sheet.tableFilter,
    grid.rows.map((row) => row[0]),
  ])
  const range = useRange(
    grid.rows,
    grid.rows.length,
    sheet.columns.length,
    (a, b) => grid.rows[a][b + 1],
    fail,
    {
      sheet,
      total: grid.total,
    },
  )
  const scroll = range.container.ref
  const [pending, confirm] = useState(null)
  function restructure(from, to) {
    confirm(null)
    range.clear()
    if (sheet.source) change(id, arrange(sheet, from, to))
    else mutate('columns', { from, to })
  }
  const reorder = useReorder(restructure)
  function keyDown(e) {
    const column = range.wholeColumn
    if (
      e.target === scroll.current &&
      column != null &&
      !sheet.source &&
      !sheet.flags &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.isComposing &&
      (e.key === 'Delete' || e.key === 'Backspace' || (pending && e.key === 'Enter'))
    ) {
      e.preventDefault()
      if (e.repeat) return
      if (sheet.columns.length === 1) return fail('Keep at least one column in the table.')
      if (pending?.column === column) return restructure(column, null)
      const rect = scroll.current.querySelectorAll('thead th')[column + 1].getBoundingClientRect()
      confirm({
        column,
        left: Math.max(4, Math.min(rect.left, window.innerWidth - 145)),
        top: rect.bottom + 4,
      })
      return
    }
    if (pending) {
      confirm(null)
      if (e.key === 'Escape') return
    }
    range.container.onKeyDown(e)
  }
  const [draft, edit] = useState(null)
  useLayoutEffect(() => {
    const node = scroll.current,
      position = positions.get(id)
    if (position?.view === view) node.scrollTo(position.x, position.y)
    return () =>
      positions.set(id, {
        view,
        x: node.scrollLeft,
        y: node.scrollTop,
      })
  }, [view, id])
  useLayoutEffect(() => {
    if (!fitContent || !onContentWidth) return
    const node = scroll.current
    const table = node.querySelector('table')
    function measure() {
      onContentWidth(table.offsetWidth + node.offsetWidth - node.clientWidth)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(table)
    measure()
    return () => observer.disconnect()
  }, [fitContent, onContentWidth, grid])
  const [header, setHeader] = useState(null)
  function headerEditor(i) {
    if (header !== i) return null
    return (
      <input
        className="grid-header-input"
        autoFocus
        aria-label={'Header ' + (i + 1)}
        defaultValue={sheet.columns[i]}
        onFocus={(e) => e.target.select()}
        onBlur={(e) => {
          setHeader(null)
          const value = e.target.value.trim()
          if (!value || value === sheet.columns[i]) return
          const columns = labels(sheet.columns.map((name, j) => (i === j ? value : name)))
          if (renameColumns) renameColumns(columns)
          else change(id, { columns, manual: true, ...(sheet.headers && { headers: columns }) })
        }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') e.currentTarget.value = sheet.columns[i]
          if (e.key === 'Escape' || e.key === 'Enter') e.currentTarget.blur()
        }}
      />
    )
  }
  function save(rid, col, value) {
    if (!draft) return
    const next = draft.value
    edit(null)
    if (value !== next) mutate('edit', { rid, col, value: next })
  }
  const filterChange = (patch) => change(id, patch)
  return (
    <>
      {editor}
      <div
        hidden={!!editor}
        className={bottom ? 'grid with-bottom' : fitContent ? 'grid fit-content' : 'grid'}
        {...range.container}
        onKeyDown={keyDown}
        onBlur={() => confirm(null)}
        onScroll={() => confirm(null)}
        onMouseDown={() => confirm(null)}
      >
        {pending && pending.column === range.wholeColumn && (
          <button
            className="delete-column"
            style={{ left: pending.left, top: pending.top }}
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
            onClick={() => restructure(pending.column, null)}
          >
            delete column?
          </button>
        )}
        <table>
          <thead>
            <tr>
              <th>#</th>
              {sheet.columns.map((c, i) => (
                <th
                  key={i}
                  {...(!sheet.preview && header === null && sheet.columns.length > 1 && reorder(i))}
                  style={
                    resizable && sheet.widths?.[i]
                      ? { minWidth: sheet.widths[i], maxWidth: sheet.widths[i] }
                      : undefined
                  }
                  aria-selected={range.selectedColumn(i)}
                  aria-sort={sheet.sort === i ? (sheet.desc ? 'descending' : 'ascending') : 'none'}
                >
                  {headerEditor(i) ?? (
                    <FilterHeader
                      sheet={sheet}
                      column={i}
                      change={filterChange}
                      replaceHyphens={
                        sheet.source || sheet.flags
                          ? undefined
                          : () => mutate('transform', { operation: 'underscores', cols: [i] })
                      }
                      selectColumn={range.selectColumn}
                      onRename={sheet.source || sheet.flags ? undefined : setHeader}
                    />
                  )}
                  {resizable && (
                    <span
                      className="wf-resize"
                      onPointerDown={(e) => {
                        e.preventDefault()
                        const grip = e.currentTarget,
                          origin = e.clientX,
                          width = grip.parentElement.offsetWidth
                        grip.setPointerCapture(e.pointerId)
                        grip.onpointermove = (move) => {
                          const size = Math.max(70, width + move.clientX - origin)
                          grip.parentElement.style.minWidth = grip.parentElement.style.maxWidth = size + 'px'
                        }
                        grip.onpointerup = (end) => {
                          grip.onpointermove = null
                          change(id, {
                            widths: { ...sheet.widths, [i]: Math.max(70, width + end.clientX - origin) },
                          })
                        }
                      }}
                    />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map(([rid, ...cells], row) => (
              <tr key={rid}>
                <td {...range.rowNumber(row)}>{rid}</td>
                {cells.map((v, col) => {
                  function start() {
                    if (sheet.source) return
                    range.choose(row, col)
                    edit({ rid, col, value: v })
                  }
                  return (
                    <td
                      key={col}
                      style={resizable && sheet.widths?.[col] ? { maxWidth: sheet.widths[col] } : undefined}
                      data-status={cellStatus?.(rid, col)}
                      title={v}
                      {...range.cell(row, col)}
                      onDoubleClick={start}
                      onKeyDown={(e) => {
                        if (!draft && e.key === 'Enter') start()
                      }}
                    >
                      {draft?.rid === rid && draft.col === col ? (
                        <input
                          autoFocus
                          aria-label={'Edit ' + sheet.columns[col]}
                          value={draft.value}
                          onChange={(e) => edit({ ...draft, value: e.target.value })}
                          onBlur={() => save(rid, col, v)}
                          onKeyDown={(e) => {
                            e.stopPropagation()
                            if (e.key === 'Escape') edit(null)
                            if (e.key === 'Enter') save(rid, col, v)
                          }}
                        />
                      ) : renderCell ? (
                        renderCell(v, col)
                      ) : (
                        v
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!grid.rows.length && <p>No matching rows</p>}
        {bottom}
      </div>
      <footer>
        <button disabled={!offset} onClick={() => change(id, { offset: offset - 100 })}>
          Previous
        </button>
        {grid.rows.length ? offset + 1 : 0}–{offset + grid.rows.length} of {grid.total.toLocaleString()}
        <button disabled={offset + 100 >= grid.total} onClick={() => change(id, { offset: offset + 100 })}>
          Next
        </button>
        <small>
          {sheet.flags
            ? 'Read-only result'
            : sheet.source
              ? sheet.preview
                ? 'Preview'
                : 'Read-only source'
              : 'Double-click a cell to edit'}
        </small>
      </footer>
    </>
  )
}
