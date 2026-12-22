import { useLayoutEffect, useRef, useId } from 'react'
import { job } from './jobs.js'
import { covered, highlight, pick, indices } from './selection.js'
import { useSelection } from './Selection.jsx'

// Track outside the scroll container, including when the pointer is stationary at an edge.
export function useDrag(ref, extend) {
  const stop = useRef()
  const latest = useRef(extend)
  latest.current = extend
  useLayoutEffect(() => () => stop.current?.(), [])
  return function start(event) {
    stop.current?.()
    const node = ref.current
    let x = event.clientX,
      y = event.clientY,
      frame,
      previous
    function end() {
      cancelAnimationFrame(frame)
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', end)
      window.removeEventListener('blur', end)
      stop.current = null
    }
    function move(e) {
      if (!(e.buttons & 1)) return end()
      x = e.clientX
      y = e.clientY
      tick()
    }
    function tick() {
      cancelAnimationFrame(frame)
      const rect = node.getBoundingClientRect()
      const left = rect.left,
        top = rect.top,
        right = left + node.clientWidth,
        bottom = top + node.clientHeight
      const first = node.querySelector('[data-range-row]')
      if (!first) return end()
      const header = node.querySelector('thead,.heading')
      const minY = top + (header?.getBoundingClientRect().height || 0) + 3
      const minX = Math.max(
        left + 3,
        first.getBoundingClientRect().left + 2,
        left + (node.querySelector('.heading,thead th')?.getBoundingClientRect().width || 0) + 3,
      )
      const speed = (v, a, b) => (v < a + 12 ? -14 : v > b - 12 ? 14 : 0)
      const dx = speed(x, minX, right),
        dy = speed(y, minY, bottom)
      const el = document
        .elementFromPoint(Math.max(minX, Math.min(x, right - 3)), Math.max(minY, Math.min(y, bottom - 3)))
        ?.closest('[data-range-row]')
      if (el && node.contains(el) && el !== previous) {
        previous = el
        latest.current(+el.dataset.rangeRow, +el.dataset.rangeCol)
      }
      if (dx || dy) {
        const ox = node.scrollLeft,
          oy = node.scrollTop
        node.scrollBy(dx, dy)
        if (ox !== node.scrollLeft || oy !== node.scrollTop) frame = requestAnimationFrame(tick)
      }
    }
    stop.current = end
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', end)
    window.addEventListener('blur', end)
  }
}

export function additive(e) {
  return e.metaKey || (e.ctrlKey && !navigator.platform.includes('Mac'))
}

export function useRange(rows, count, columns, value, fail, { sheet, total = rows?.length } = {}) {
  const ref = useRef(),
    moving = useRef(false),
    dragged = useRef(false),
    start = useRef(),
    local = useId()
  const { selected, update, grids, copy } = useSelection()
  const id = sheet?.id || local,
    offset = sheet?.offset || 0
  const view = sheet
    ? JSON.stringify([
        sheet.columnOrder,
        sheet.sort,
        sheet.desc,
        sheet.numericSort,
        sheet.filter,
        sheet.comparisonRows,
        sheet.columnFilters,
        sheet.tableFilter,
        sheet.repeated,
        sheet.related,
      ])
    : rows
  const saved = selected.get(id)
  const selection = saved && saved.view === view && (saved.total === total || saved.preview) ? saved : null
  const [r, c, y, x] = selection?.range || []
  useLayoutEffect(() => {
    if (!rows) return
    if (selection?.preview && !sheet?.preview) update(id, { ...selection, total, preview: false }, true)
    if (saved && !selection) update(id, null, true)
    grids.set(id, {
      node: ref.current,
      fail,
      async load(parts, solo) {
        const cols = indices(parts, 1)
        if (!sheet || parts.every(({ box: [a, , d] }) => a >= offset && d < offset + count))
          return { parts, cols, get: (a, b) => value(a - offset, b) }
        const data = await job({ action: 'selection', sheet, cols, parts, solo })
        if (solo) return data
        const keys = new Map(cols.map((c, i) => [c, i]))
        return { parts, cols, get: (a, b) => data.get(a)?.[keys.get(b)] }
      },
    })
    return () => grids.delete(id)
  })
  function focus(el) {
    moving.current = true
    el.focus({ preventScroll: true })
    moving.current = false
  }
  function focusCell(a, b) {
    const el = ref.current.querySelector(
      '[data-range-row="' + (a - offset) + '"][data-range-col="' + b + '"]',
    )
    if (el) focus(el)
    return el
  }
  function apply(range, kind, add = false, base = selection) {
    update(id, { ...pick(base, range, kind, add), view, total, preview: sheet?.preview }, add)
  }
  function choose(a, b) {
    apply([a + offset, b, a + offset, b])
  }
  function selectColumn(column, e) {
    focus(ref.current)
    apply([0, column, Math.max(0, total - 1), column], 'column', additive(e))
  }
  function rowNumber(index) {
    const a = index + offset,
      box = [a, 0, a, columns - 1]
    function activate(e) {
      focus(ref.current)
      apply(box, 'row', additive(e))
    }
    return {
      'data-row-number': true,
      role: 'rowheader',
      tabIndex: 0,
      'aria-selected': !!selection?.parts.some((p) => p.kind === 'row') && covered(selection.parts, box),
      onClick: activate,
      onKeyDown(e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          activate(e)
        }
      },
    }
  }
  const drag = useDrag(ref, (a, b) => {
    const { anchor, base, add, origin } = start.current
    if (a === origin[0] && b === origin[1] && !dragged.current) return
    dragged.current = true
    focusCell(...anchor)
    apply([...anchor, a + offset, b], 'cells', add, base)
  })
  function keyDown(e) {
    if (e.target.closest('thead,input,textarea,select,[contenteditable]')) return
    if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase()
      if (key === 'a' && !e.altKey && !e.shiftKey && selection?.parts.length && total && columns) {
        e.preventDefault()
        apply([0, 0, total - 1, columns - 1])
      } else if (key === 'c' && selection) {
        e.preventDefault()
        copy(fail)
      }
      return
    }
    if (!selection) return
    if (!total) {
      if (e.key === 'Escape') update(id, null, true)
      return
    }
    if (e.key === 'Escape') {
      const a = Math.max(offset, Math.min(offset + count - 1, r))
      focusCell(a, c)
      choose(a - offset, c)
      return
    }
    const delta = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]
    if (!delta) return
    e.preventDefault()
    const a = Math.max(offset, Math.min(offset + count - 1, y + delta[0])),
      b = Math.max(0, Math.min(columns - 1, x + delta[1]))
    apply(e.shiftKey ? [r, c, a, b] : [a, b, a, b])
    focusCell(a, b)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  function cell(a, b) {
    const style = highlight(selection, a + offset, b)
    return {
      'data-range-row': a,
      'data-range-col': b,
      tabIndex: 0,
      style,
      'aria-selected': !!style.boxShadow,
      onFocus(e) {
        if (!moving.current && e.target === e.currentTarget) choose(a, b)
      },
      onMouseDown(e) {
        if (e.button !== 0 || e.target.closest('input,textarea,select')) return
        dragged.current = false
        const add = additive(e)
        if (add || !e.target.closest('button,[role=button]')) {
          e.preventDefault()
          focus(e.currentTarget)
        }
        const anchor = e.shiftKey && selection ? [r, c] : [a + offset, b]
        start.current = { anchor, add, base: selection, origin: [a, b] }
        apply([...anchor, a + offset, b], 'cells', add)
        drag(e)
      },
      onClickCapture(e) {
        if ((dragged.current || additive(e)) && e.detail) {
          e.preventDefault()
          e.stopPropagation()
        }
        dragged.current = false
      },
    }
  }
  return {
    wholeColumn:
      selection?.parts.length === 1 &&
      selection.parts[0].kind === 'column' &&
      selection.parts[0].box[0] === 0 &&
      selection.parts[0].box[2] === Math.max(0, total - 1)
        ? selection.parts[0].box[1]
        : null,
    clear: () => update(id, null, true),
    selectedColumn: (i) =>
      !!selection?.parts.some((p) => p.kind === 'column') &&
      covered(selection.parts, [0, i, Math.max(0, total - 1), i]),
    selectColumn,
    rowNumber,
    container: { ref, tabIndex: -1, onKeyDown: keyDown },
    cell,
    choose,
  }
}
