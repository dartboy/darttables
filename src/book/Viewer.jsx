import { NumberActions } from '../NumberActions.jsx'
import { physical, arrange } from '../columns.js'
import { useReorder } from '../useReorder.js'
import { hasFilters } from '../filters.js'
import { Toolbar, Menu, OptionsMenu } from '../Toolbar.jsx'
import { Undo2, Redo2 } from 'lucide-react'
import { FilterHeader } from '../Filters.jsx'
import { darkStyle } from './colors.js'
import { useDrag, additive } from '../useRange.js'
import { writeCopy } from '../range.js'
import { pick, highlight, covered } from '../selection.js'
import { useSelection } from '../Selection.jsx'
import { useEditHistory, shortcut } from '../useEditHistory.js'
import Snapshot from './Snapshot.jsx'
import Papa from 'papaparse'
import { inputValue } from './edit.js'
import React, { useState, useRef, useEffect, useMemo } from 'react'
import { axis, projectLayout, projectColumns } from './axis.js'
import { letter, key } from './core.js'
import { Progress } from '../Preview.jsx'
import { client } from './client.js'
const emptyView = {}
const positions = new Map()
const blank = { width: 100, height: 24, h: [], w: [], freeze: [0, 0], end: [1, 1], merges: [] }
export default function Viewer({
  book,
  initial,
  keepBook,
  retry,
  close,
  fail,
  update,
  add,
  perform,
  go,
  route,
  dark,
  strip,
  join,
  busy,
}) {
  const [snapshot, setSnapshot] = useState(book.source && initial?.newSource ? true : null)
  const [api] = useState(() => initial || client())
  const [ready, setReady] = useState(!!initial)
  const loadSheet = api.loadSheet
  const [progress, setProgress] = useState({ count: 0 })
  const i = route.index
  const settings = book.views?.[i] || emptyView
  const view = useMemo(() => {
    const { original, ...query } = settings
    return query
  }, [
    settings.columnOrder,
    settings.filter,
    settings.header,
    settings.sort,
    settings.desc,
    settings.numericSort,
    settings.sections,
    settings.global,
    settings.tableFilter,
    settings.columnFilters,
  ])
  const [projection, project] = useState({})
  const routeIndex = useRef(i)
  routeIndex.current = i
  const { order, total = 0, labels, hasSections } = projection
  const [heights, grow] = useState([])
  const [resize, setResize] = useState(null)
  const [base, setLayout] = useState(blank),
    [done, finish] = useState(false)
  const preview = book.format === 'xlsx' && !done
  const current = done && projection.index === i && projection.view === view && projection.base === base
  // A cached preview is in source order. Keep it out of filtered or sorted views.
  const waiting = !current && (hasFilters(view) || view.sort != null || !!order)
  const layout = useMemo(
    () => projectColumns(projectLayout(base, order), view.columnOrder),
    [base, order, view.columnOrder],
  )
  const sourceCol = (n) => physical(view, n - 1) + 1
  const source = (n) => (order ? order[n - 1] : n)
  function change(patch) {
    update((state) => ({
      books: state.books.map((b) =>
        b.id === book.id ? { ...b, views: { ...b.views, [i]: { ...settings, ...patch } } } : b,
      ),
    }))
  }
  const sheet = useMemo(
    () => ({
      ...view,
      workbook: true,
      preview,
      columns: Array.from(
        { length: Math.min(16384, Math.max(32, layout.end[1] + 10, view.columnOrder?.length || 0)) },
        (_, j) => labels?.[j] || letter(sourceCol(j + 1)),
      ),
    }),
    [view, labels, layout, preview],
  )
  const reorder = useReorder((from, to) => {
    const { columns, ...patch } = arrange(sheet, from, to)
    change(patch)
    choose(r, to + 1)
  })
  const facets = useMemo(
    () => ({
      separatorFor: (column) => api.request('separator', { i, view, column }),
      colorsFor: (column) => api.request('colors', { i, view, column }),
      swatch: (color) => {
        if (!dark || settings.original) return color || 'white'
        return color ? darkStyle({ backgroundColor: color }).backgroundColor : 'var(--card)'
      },
      valuesFor: (column, search, limit) => api.request('values', { i, view, column, search, limit }),
      hasChoice: (column, values) => api.request('hasChoice', { i, view, column, values }),
    }),
    [i, view, api, dark, settings.original],
  )
  const [cells, setCells] = useState(new Map())
  const [draft, type] = useState(null)
  const bar = useRef(),
    locking = useRef(false)
  const [pos, move] = useState([0, 0, 800, 500])
  const { notify, grids } = useSelection()
  const [selection, setSelection] = useState(() => pick(null, [1, 1, 1, 1]))
  const sel = selection.range
  const [gutter, setGutter] = useState(52)
  const addressRef = useRef()
  const firstRow = (view.header || 0) + 1,
    lastRow = order?.length ?? layout.end[0]
  const lastCol = Math.max(1, layout.end[1])
  const dragStart = useRef()
  function select(range, kind, add = false, base = selection) {
    setSelection(pick(base, range, kind, add))
  }
  React.useLayoutEffect(() => {
    const observer = new ResizeObserver(() => setGutter(addressRef.current.offsetWidth))
    observer.observe(addressRef.current)
    grids.set(scroller, { clear: () => setSelection((s) => ({ ...s, parts: [] })) })
    return () => {
      observer.disconnect()
      grids.delete(scroller)
    }
  }, [grids])
  const scroller = useRef()
  const positionKey = book.id + ':' + i
  const currentSelection = useRef({ sel, sourceRow: sel[0] })
  const restoredRow = useRef()
  const pendingScroll = useRef()
  const drag = useDrag(scroller, (a, b) => {
    const { anchor, base, add, origin } = dragStart.current
    if (a === origin[0] && b === origin[1] && !dragStart.current.moved) return
    dragStart.current.moved = true
    select([...anchor, a, b], 'cells', add, base)
  })
  React.useLayoutEffect(() => {
    type(null)
    setCells(new Map())
    setLayout(blank)
    project({})
    grow([])
    finish(false)
    setProgress({ count: 0 })
    const saved = positions.get(positionKey)
    select(saved?.sel || [1, 1, 1, 1])
    pendingScroll.current = saved
    restoredRow.current = saved?.sourceRow
    const node = scroller.current
    node.scrollTo(0, 0)
    return () =>
      positions.set(positionKey, {
        ...currentSelection.current,
        left: node.scrollLeft,
        top: node.scrollTop,
      })
  }, [positionKey])
  React.useLayoutEffect(() => {
    currentSelection.current = { sel, sourceRow: source(sel[0]) }
  }, [sel, order])
  React.useLayoutEffect(() => {
    const target = pendingScroll.current
    if (!target || layout === blank) return
    const node = scroller.current
    node.scrollTo(target.left, target.top)
    if (done || (node.scrollTop === target.top && node.scrollLeft === target.left))
      pendingScroll.current = null
  }, [layout, done])
  const [top, left, width, height] = pos
  const [r, c, y, x] = sel
  const vertical = useMemo(
    () =>
      axis(
        preview ? 100 : (order?.length ?? Math.min(1048576, Math.max(200, layout.end[0] + 50))),
        layout.height,
        [...layout.h, ...heights],
        layout.freeze[0],
      ),
    [layout, heights, preview],
  )
  const horizontal = useMemo(
    () =>
      axis(sheet.columns.length, layout.width, resize ? [...layout.w, resize] : layout.w, layout.freeze[1]),
    [layout, resize, sheet.columns.length],
  )
  // Overscan both axes so momentum scrolling has cells ready between frames.
  const rows = vertical.visible(Math.max(0, top - 160), height + 320),
    visibleCols = horizontal.visible(Math.max(0, left - 160), width + 320)
  const start = visibleCols.find((n) => n > horizontal.frozen) || 1
  const cols = [
    ...new Set([
      ...visibleCols,
      ...Array.from({ length: Math.min(16, start - 1) }, (_, j) => start - j - 1).filter((n) =>
        horizontal.span(n),
      ),
    ]),
  ].sort((a, b) => a - b)
  useEffect(() => {
    if (!done || base === blank || draft !== null) return
    let live = true
    const timer = setTimeout(
      () =>
        api
          .request('query', { i, view })
          .then((next) => {
            if (!live) return
            if (order || next.order || (projection.view && projection.view !== view)) {
              const row = restoredRow.current ?? currentSelection.current.sourceRow
              const n = next.order ? next.order.indexOf(row) + 1 : row
              choose(n || 1, currentSelection.current.sel[1])
              if (
                !restoredRow.current &&
                !pendingScroll.current &&
                (!n || !order || !next.order || next.order.length !== order.length)
              )
                scroller.current.scrollTop = 0
            }
            restoredRow.current = undefined
            project({ ...next, view, base, index: i })
          })
          .catch((e) => {
            if (live) fail(e.message)
          }),
      view.filter ? 160 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [done, base, view, i, draft !== null])
  React.useLayoutEffect(() => {
    grow([])
  }, [layout, resize])
  React.useLayoutEffect(() => {
    const extra = new Map()
    for (const el of scroller.current.querySelectorAll('[data-wrap]')) {
      const n = Number(el.dataset.wrap),
        h = el.scrollHeight + 6
      if (Math.min(1000, h) > vertical.span(n)) extra.set(n, Math.max(h, extra.get(n) || 0))
    }
    if (extra.size) grow((old) => [...old, ...Array.from(extra, ([n, h]) => [n, n, Math.min(1000, h)])])
  }, [cells, layout, resize])
  const resizing = useRef()
  useEffect(() => () => resizing.current?.(), [i])
  function resizeColumn(ev, b) {
    ev.preventDefault()
    if (draft !== null) return
    const start = ev.clientX,
      initial = horizontal.span(b)
    const size = (x) => Math.max(36, Math.min(1000, Math.round(initial + x - start)))
    const move = (e) => setResize([b, b, size(e.clientX)])
    function cleanup() {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', end)
      window.removeEventListener('blur', cancel)
      resizing.current = null
    }
    function cancel() {
      cleanup()
      setResize(null)
    }
    function end(e) {
      cleanup()
      if (e.clientX !== start)
        commit([{ i, c: sourceCol(b), width: size(e.clientX) }]).finally(() => setResize(null))
      else setResize(null)
    }
    resizing.current = cancel
    window.addEventListener('blur', cancel)
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', end)
  }
  async function fit(column) {
    if (draft !== null) return
    try {
      const width = await api.request('fit', { i, view, column: column - 1 })
      if (routeIndex.current === i) await commit([{ i, c: sourceCol(column), width }])
    } catch (e) {
      fail(e.message)
    }
  }
  function measure() {
    const el = scroller.current
    if (!el) return
    move([el.scrollTop, el.scrollLeft, el.clientWidth, el.clientHeight])
  }
  useEffect(() => {
    let live = true
    if (initial) initial.newSource = false
    let retain = !!initial && book.format === 'xlsx'
    if (!initial)
      api
        .request('open', book)
        .then(() => {
          if (live) {
            if (book.format === 'xlsx') {
              keepBook(book, api, true)
              retain = true
            }
            setReady(true)
          }
        })
        .catch((e) => {
          if (live) fail(e.message)
        })
    const observer = new ResizeObserver(measure)
    observer.observe(scroller.current)
    return () => {
      live = false
      observer.disconnect()
      if (!retain) api.close()
    }
  }, [])
  useEffect(() => {
    if (!ready) return
    if (book.format === 'xlsx')
      return loadSheet(i, (state) => {
        if (routeIndex.current !== i) return
        setProgress(state)
        if (state.layout) setLayout(state.layout)
        finish(!!state.done)
      })
    let live = true
    let to = 60
    async function load() {
      try {
        while (live) {
          const res = await api.request('load', { i, rows: to })
          if (!live) return
          if (to === 60) {
            const preview = await api.request('view', { i, rows, cols: cols.map(sourceCol), cached: true })
            if (!live) return
            setCells(new Map(preview.cells.map((v) => [key(v.r, v.c), v])))
          }
          setLayout(res.layout)
          finish(res.done)
          if (res.done) break
          to += 3000
          await new Promise((resolve) => setTimeout(resolve, 16))
        }
      } catch (e) {
        if (live) fail(e.message)
      }
    }
    load()
    return () => {
      live = false
    }
  }, [ready, i])
  useEffect(() => {
    if (!ready) return
    let live = true
    const rr = new Set([...rows, r]),
      cc = new Set([...cols, c])
    for (const [a, b, d, e] of layout.merges)
      if (rows.some((v) => v >= a && v <= d) && cols.some((v) => v >= b && v <= e)) {
        rr.add(a)
        cc.add(b)
      }
    const request = {
      i,
      cached: preview,
      rows: [...rr]
        .filter((n) => !preview || n <= 100)
        .map(source)
        .filter(Boolean),
      cols: [...cc].map(sourceCol),
    }
    async function refresh() {
      if (layout === blank) return
      const res = await api.request('view', request)
      if (live) setCells(new Map(res.cells.map((v) => [key(v.r, v.c), v])))
    }
    refresh().catch((e) => {
      if (live) fail(e.message)
    })
    return () => {
      live = false
    }
  }, [ready, i, rows.join(), cols.join(), r, c, layout, preview])
  function choose(a, b, extend = false) {
    select(extend ? [r, c, a, b] : [a, b, a, b])
  }
  const history = book.history || [],
    cursor = book.cursor ?? history.length
  const latestHistory = useRef()
  latestHistory.current = book.history
  const active = cells.get(key(source(r), sourceCol(c)))
  async function commit(batch, step) {
    if (preview || locking.current) return
    locking.current = true
    try {
      const next = batch ? [...history.slice(0, cursor), batch] : history
      if (batch?.length > 50000 || JSON.stringify(next).length > 8000000)
        throw Error('Workbook history limit reached. Save a copy and reopen it.')
      const pointer = batch ? next.length : cursor + step
      const result = await api.request('edit', { i, history: next, cursor: pointer })
      update((s) => ({
        books: s.books.map((b) => (b.id === book.id ? { ...b, history: next, cursor: pointer } : b)),
      }))
      if (routeIndex.current !== i) return
      setLayout(result)
      type(null)
      scroller.current?.focus()
    } catch (e) {
      fail(e.message)
    } finally {
      locking.current = false
    }
  }
  function begin(value = inputValue(active)) {
    if (preview) return
    type(value)
    bar.current.focus()
    if (value === inputValue(active)) bar.current.select()
  }
  function fill(data) {
    const batch = []
    if (!source(r) || !source(r + data.length - 1))
      return fail('Paste within visible rows or clear filters first.')
    data.forEach((row, a) =>
      row.forEach((input, b) => batch.push({ i, r: source(r + a), c: sourceCol(c + b), input })),
    )
    commit(batch)
  }
  async function copy(cut, clearOnly = false) {
    if (!selection.parts.length || (preview && cut)) return
    let result
    const load = async () =>
      (result = await api.request(preview ? 'previewSelection' : 'selection', {
        i,
        view,
        parts: selection.parts,
        cut,
        clearOnly,
      }))
    try {
      if (clearOnly) await load()
      else if (!(await writeCopy(load, fail, notify))) return
      if (cut && result.batch.length && routeIndex.current === i) {
        if (latestHistory.current !== book.history)
          return fail('The worksheet changed. Select the cells again.')
        await commit(result.batch)
      }
    } catch (e) {
      fail(e.message)
    }
  }
  function transformColumns(operation, cols) {
    perform('Updating columns', async () => {
      const batch = await api.request('transform', { i, view, operation, cols })
      if (!batch.length || routeIndex.current !== i) return
      if (latestHistory.current !== book.history)
        throw Error('The worksheet changed. Select the columns again.')
      await commit(batch)
    })
  }
  function stepHistory(action) {
    const step = action === 'undo' ? -1 : 1
    if (ready && !busy && cursor + step >= 0 && cursor + step <= history.length) commit(null, step)
  }
  useEditHistory(true, stepHistory)
  function navigate(e) {
    if (e.target !== scroller.current || !source(r)) return
    if (e.key === 'Escape') {
      choose(r, c)
      return
    }
    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase()
      if (k === 'a' && !e.altKey && !e.shiftKey && selection.parts.length && lastRow) {
        e.preventDefault()
        select([1, 1, preview ? Math.min(100, lastRow) : lastRow, lastCol])
      } else if (k === 'c' || k === 'x') {
        e.preventDefault()
        copy(k === 'x')
      }
      return
    }
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault()
      begin()
      return
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      copy(true, true)
      return
    }
    if (e.key.length === 1 && !e.altKey) {
      e.preventDefault()
      begin(e.key)
      return
    }

    const delta = {
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      Tab: [0, e.shiftKey ? -1 : 1],
    }[e.key]
    if (!delta) return
    e.preventDefault()
    const next = (v, d, ax, max) => {
      let n = v + d
      while (n > 0 && n <= max && !ax.span(n)) n += d || 1
      return n < 1 || n > max ? v : n
    }
    const merge = layout.merges.find(([a, b, d, e]) => y >= a && y <= d && x >= b && x <= e)
    let a = next(merge && delta[0] > 0 ? merge[2] : y, delta[0], vertical, vertical.count),
      b = next(merge && delta[1] > 0 ? merge[3] : x, delta[1], horizontal, horizontal.count)
    const target = layout.merges.find(([u, v, w, z]) => a >= u && a <= w && b >= v && b <= z)
    if (target) [a, b] = target
    choose(a, b, e.shiftKey && e.key !== 'Tab')
    const el = scroller.current
    if (!el) return
    function scroll(ax, v, offset, extent) {
      if (v <= ax.frozen) return offset
      return Math.max(0, ax.at(v + 1) - extent, Math.min(offset, ax.at(v) - ax.at(ax.frozen + 1)))
    }
    el.scrollTo(scroll(horizontal, b, left, width - gutter - 3), scroll(vertical, a, top, height - 28))
  }
  function saveFile(action, format) {
    perform('Downloading workbook', async () => {
      if (
        action === 'convert' &&
        !confirm(
          'ODS conversion may change formulas, cached results and formatting or omit unsupported objects. Save a native copy for full fidelity. Continue?',
        )
      )
        return
      const handle = await showSaveFilePicker({
        suggestedName: book.name.replace(
          /\.[^.]+$/,
          (action === 'results' ? ' results.' : ' copy.') + format,
        ),
      })
      const args = { handle, i, format, view }
      const result = await api.request(action, args)
      if (result.stale && confirm('Some formulas may have stale or missing results. Save anyway?'))
        await api.request(action, { ...args, acknowledged: true })
    })
  }
  const drawn = new Set()
  function render(a, b) {
    const header = !a || !b
    let d = a,
      e = b
    if (!header) {
      const merge = layout.merges.find(([u, v, w, z]) => a >= u && a <= w && b >= v && b <= z)
      if (merge) [a, b, d, e] = merge
    }
    const id = a + ':' + b
    if (drawn.has(id)) return null
    drawn.add(id)
    const cell = !header && cells.get(key(source(a), sourceCol(b)))
    const css = dark && !settings.original ? darkStyle(cell?.css) : cell?.css
    let spill = b
    if (
      cell?.text &&
      typeof cell.value === 'string' &&
      a === d &&
      b === e &&
      css?.whiteSpace !== 'pre-wrap' &&
      !['center', 'right', 'end'].includes(css?.textAlign)
    ) {
      for (let k = b + 1; k <= cols.at(-1); k++) {
        if (k === horizontal.frozen + 1) break
        const other = cells.get(key(source(a), sourceCol(k)))
        if (
          other?.text ||
          other?.formula ||
          layout.merges.some(([u, v, w, z]) => a >= u && a <= w && k >= v && k <= z)
        )
          break
        spill = k
      }
    }
    const marking = header ? {} : highlight(selection, a, b, d, e)
    const selected = !!marking.boxShadow
    function selectRow(ev) {
      scroller.current.focus({ preventScroll: true })
      select([a, 1, a, lastCol], 'row', additive(ev))
    }
    const fixedY = a <= vertical.frozen,
      fixedX = b <= horizontal.frozen
    const style = {
      ...(!header && css),
      ...marking,
      top: a ? 26 + vertical.at(a) : 0,
      left: b ? gutter + horizontal.at(b) : 0,
      width: b ? horizontal.span(b, e) : gutter,
      height: a ? vertical.span(a, d) : 26,
      zIndex: (header ? 8 : 0) + 2 * Number(fixedY) + 2 * Number(fixedX) + Number(spill > b),
    }
    // Keep a wide centered title readable while its merged range scrolls.
    const inset = css?.textAlign === 'center' && e > b && style.width > width - gutter
    const clippedLeft = inset ? Math.max(0, left + gutter - style.left) : 0
    const clippedRight = inset ? Math.max(0, style.left + style.width - left - width) : 0
    const contentStyle = {
      textAlign: css?.textAlign || (typeof cell?.value === 'number' ? 'right' : undefined),
      marginLeft: clippedLeft,
      width: inset ? Math.max(0, style.width - clippedLeft - clippedRight - 10) : '100%',
      ...(spill > b && {
        width: 'max-content',
        maxWidth: horizontal.span(b, spill) - 10,
        backgroundColor: selected ? undefined : css?.backgroundColor,
      }),
    }
    return (
      <div
        key={id}
        {...(!a && b > 0 && current && draft === null && reorder(b - 1))}
        role={!a && b ? 'columnheader' : a && !b ? 'rowheader' : header ? 'presentation' : 'gridcell'}
        data-row-number={a && !b ? true : undefined}
        tabIndex={a && !b ? 0 : undefined}
        onKeyDown={
          a && !b
            ? (ev) => {
                if (ev.key === 'Enter' || ev.key === ' ') {
                  ev.preventDefault()
                  selectRow(ev)
                }
              }
            : undefined
        }
        data-cell={header ? undefined : letter(sourceCol(b)) + source(a)}
        aria-selected={
          selected ||
          !!(
            !a &&
            b &&
            lastRow >= firstRow &&
            selection.parts.some((p) => p.kind === 'column') &&
            covered(selection.parts, [firstRow, b, lastRow, b])
          ) ||
          !!(
            a &&
            !b &&
            selection.parts.some((p) => p.kind === 'row') &&
            covered(selection.parts, [a, 1, a, lastCol])
          )
        }
        data-range-row={header ? undefined : a}
        data-range-col={header ? undefined : b}
        title={cell?.stale ? 'Unsupported formula or dependency. Cached result may be stale.' : cell?.formula}
        className={
          header
            ? 'heading' + (style.width < 36 ? ' narrow' : '')
            : 'datum' + (cell?.stale ? ' stale' : '') + (spill > b ? ' spill' : '')
        }
        style={style}
        onDoubleClick={() => {
          if (!header) begin(inputValue(cell))
        }}
        onMouseDown={(ev) => {
          if (a && !b && ev.button === 0) {
            ev.preventDefault()
            selectRow(ev)
          }
          if (!header && ev.button === 0) {
            ev.preventDefault()
            drag(ev)
            if (draft !== null && draft !== inputValue(active)) fill([[draft]])
            type(null)
            scroller.current.focus()
            const anchor = ev.shiftKey && selection.parts.length ? [r, c] : [a, b]
            dragStart.current = { anchor, add: additive(ev), base: selection, origin: [a, b] }
            select([...anchor, a, b], 'cells', additive(ev))
          }
        }}
      >
        {!a
          ? b > 0 && (
              <>
                <FilterHeader
                  sheet={sheet}
                  column={b - 1}
                  rows={facets}
                  replaceHyphens={
                    current && ready && !busy && draft === null
                      ? () => transformColumns('underscores', [b])
                      : undefined
                  }
                  change={change}
                  loadColumn={() => api.request('column', { i, view, column: b - 1 })}
                  selectColumn={(_, ev) => {
                    const first = (view.header || 0) + 1
                    const last = order?.length ?? layout.end[0]
                    if ((!current && !preview) || last < first) return
                    scroller.current.focus({ preventScroll: true })
                    select([first, b, preview ? Math.min(100, last) : last, b], 'column', additive(ev))
                  }}
                />
                <span
                  className="width-grip"
                  title="Drag to resize · Double-click to fit"
                  onMouseDown={(ev) => !preview && resizeColumn(ev, b)}
                  onDoubleClick={() => !preview && fit(b)}
                />
              </>
            )
          : !b
            ? source(a)
            : cell?.text && (
                <span
                  data-wrap={css?.whiteSpace === 'pre-wrap' && a === d ? a : undefined}
                  style={contentStyle}
                >
                  {cell.text}
                </span>
              )}
      </div>
    )
  }
  // A sticky origin per frozen axis keeps cells pinned between virtual viewport updates.
  const layers = Array.from({ length: 8 }, () => [])
  for (const a of [0, ...rows])
    for (const b of [0, ...cols]) {
      const cell = render(a, b)
      if (!cell) continue
      const layer = (a && b ? 0 : 4) + (a <= vertical.frozen ? 2 : 0) + (b <= horizontal.frozen ? 1 : 0)
      layers[layer].push(cell)
    }

  return (
    <>
      <Toolbar
        progress={preview && <Progress preview={progress} retry={retry} close={close} />}
        key={i}
        sheet={sheet}
        change={change}
        count={projection.count}
        total={current ? total : null}
      >
        {view.sort != null && <button onClick={() => change({ sort: null })}>Clear sort</button>}
        {hasSections && view.sections !== false && view.sort != null && (
          <label>
            <input
              type="checkbox"
              checked={!!view.global}
              onChange={(e) => change({ global: e.target.checked })}
            />{' '}
            Global sort
          </label>
        )}
        <Menu name="Actions">
          <NumberActions
            parts={selection.parts}
            first={firstRow}
            last={lastRow}
            disabled={!ready || !current || !!busy || draft !== null}
            apply={transformColumns}
          />
          <button disabled={!ready || draft !== null} onClick={() => setSnapshot(false)}>
            Open as table
          </button>
          <button disabled={!ready || draft !== null} onClick={() => setSnapshot(true)}>
            Add to Sources
          </button>
          {join}
        </Menu>
        <button
          className="history-step"
          aria-label="Undo"
          title={shortcut.undo}
          disabled={!ready || busy || !cursor}
          onClick={() => stepHistory('undo')}
        >
          <Undo2 size={16} />
        </button>
        <button
          className="history-step"
          aria-label="Redo"
          title={shortcut.redo}
          disabled={!ready || busy || cursor === history.length}
          onClick={() => stepHistory('redo')}
        >
          <Redo2 size={16} />
        </button>
        <Menu name="Download">
          <button
            disabled={!ready || draft !== null}
            onClick={() => saveFile('save', book.format)}
            title={'Full workbook · ' + book.format.toUpperCase()}
          >
            Save a copy
          </button>
          {book.format === 'ods' && (
            <button disabled={!ready || draft !== null} onClick={() => saveFile('convert', 'xlsx')}>
              Full workbook · XLSX
            </button>
          )}
          {['xlsx', 'csv', 'tsv'].map((format) => (
            <button
              key={format}
              disabled={!ready || draft !== null}
              onClick={() => saveFile('results', format)}
            >
              Visible values · {format.toUpperCase()}
            </button>
          ))}
        </Menu>
        <OptionsMenu name="Sheet options">
          <label>
            <input
              type="checkbox"
              checked={view.header === 1}
              onChange={(e) => change({ header: e.target.checked ? 1 : 0 })}
            />{' '}
            Use first row as headers
          </label>
          {view.header > 1 ? (
            <button onClick={() => change({ header: 0 })}>Clear header (row {view.header})</button>
          ) : source(r) > 1 ? (
            <button onClick={() => change({ header: source(r) })}>Use row {source(r)} as header</button>
          ) : null}
          {hasSections && (
            <label>
              <input
                type="checkbox"
                checked={view.sections !== false}
                onChange={(e) => change({ sections: e.target.checked })}
              />{' '}
              Keep sections
            </label>
          )}
          {dark && (
            <label>
              <input
                type="checkbox"
                checked={!!settings.original}
                onChange={(e) => change({ original: e.target.checked })}
              />{' '}
              Original colors
            </label>
          )}
        </OptionsMenu>
      </Toolbar>
      {snapshot !== null && ready && (
        <Snapshot
          key={String(snapshot) + i}
          {...{ book, i, sel: order || view.columnOrder ? [1, 1, 1, 1] : sel, api, perform, add, go }}
          source={snapshot}
          close={() => setSnapshot(null)}
        />
      )}
      {strip}
      <div className="formula-row">
        <strong
          ref={addressRef}
          style={{
            minWidth: 'calc(' + String(Math.max(vertical.count, layout.end[0])).length + 'ch + 15px)',
          }}
        >
          {source(r) ? letter(sourceCol(c)) + source(r) : '—'}
        </strong>
        <label className="formula-symbol" htmlFor="formula-input" aria-hidden="true">
          fx
        </label>
        <input
          id="formula-input"
          disabled={preview || !source(r)}
          aria-label="Formula bar"
          ref={bar}
          className="formula-bar"
          value={draft ?? inputValue(active)}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              type(null)
              scroller.current.focus()
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              if (draft !== null && draft !== inputValue(active)) fill([[draft]])
              else {
                type(null)
                scroller.current.focus()
              }
            }
          }}
        />
        {draft !== null && <small>Enter to save · Esc to cancel</small>}
        {(projection.stale || [...cells.values()].some((v) => v.stale)) && (
          <small>⚠ Highlighted results may be stale</small>
        )}
        {!done && !preview && <small>Loading worksheet… {layout.end[0]} rows</small>}
      </div>
      <div
        className={'paper' + (settings.original || !dark ? ' original-colors' : '')}
        ref={scroller}
        tabIndex={0}
        role="grid"
        aria-label={book.sheets[i].name}
        onPaste={(e) => {
          e.preventDefault()
          if (preview) return
          const text = e.clipboardData.getData('text/plain').replace(/\r?\n$/, '')
          if (text.length > 2000000) return fail('Paste up to 2 MB at a time')
          fill(Papa.parse(text, { delimiter: '\t' }).data)
        }}
        onScroll={measure}
        onKeyDown={navigate}
      >
        <div
          className="paper-cells"
          style={{
            visibility: waiting ? 'hidden' : undefined,
            width: horizontal.total + gutter,
            height: vertical.total + 26,
          }}
        >
          {layers.map((cells, index) =>
            index === 0 ? (
              cells
            ) : (
              <div
                key={index}
                className="pinned-layer"
                style={{ left: index & 1 ? 0 : undefined, top: index & 2 ? 0 : undefined, zIndex: 2 + index }}
              >
                {cells}
              </div>
            ),
          )}
        </div>
      </div>
    </>
  )
}
