import React, { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'
import { combine } from './selection.js'
import { writeCopy } from './range.js'

const Context = createContext(null)
export const useSelection = () => useContext(Context)

export function SelectionMain({ children }) {
  const [selected, set] = useState(new Map())
  const [notice, show] = useState(null)
  const grids = useRef(new Map()).current
  const timer = useRef()
  function notify({ count, rows }) {
    clearTimeout(timer.current)
    show('Copied ' + count.toLocaleString() + ' ' + (rows ? 'row' : 'value') + (count === 1 ? '' : 's'))
    timer.current = setTimeout(() => show(null), 2000)
  }
  function update(id, next, add) {
    const keys = add ? [] : [...grids.keys()]
    set((old) => {
      const result = new Map(old)
      for (const key of keys) result.delete(key)
      if (next?.parts.length) result.set(id, next)
      else result.delete(id)
      return result
    })
  }
  useLayoutEffect(() => {
    function outside(e) {
      if (
        e.button ||
        e.target.closest(
          'button,a,input,textarea,select,label,summary,dialog,[contenteditable],[role=button],.tools,.filter-header,[data-range-row],[data-row-number],.heading,.formula-row',
        )
      )
        return
      for (const grid of grids.values()) grid.clear?.()
      update(null, null, false)
    }
    document.addEventListener('mousedown', outside, true)
    return () => {
      document.removeEventListener('mousedown', outside, true)
      clearTimeout(timer.current)
    }
  }, [])
  function copy(fail) {
    const active = [...grids.entries()]
      .filter(([id, g]) => selected.has(id) && g.node.isConnected)
      .sort(([, a], [, b]) => (a.node.compareDocumentPosition(b.node) & 4 ? -1 : 1))
    if (!active.length) return
    writeCopy(
      async () => {
        const tables = await Promise.all(
          active.map(([id, g]) => g.load(selected.get(id).parts, active.length === 1)),
        )
        if (tables[0].text !== undefined) return tables[0]
        return combine(tables)
      },
      fail,
      notify,
    )
  }
  useLayoutEffect(() => {
    function shortcut(e) {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'c') return
      if (
        e.target.closest('input,textarea,select,[contenteditable],dialog') ||
        !window.getSelection().isCollapsed
      )
        return
      const active = [...grids.entries()].find(([id]) => selected.has(id))
      if (!active) return
      e.preventDefault()
      copy(active[1].fail)
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  })
  return (
    <Context.Provider value={{ selected, update, grids, copy, notify }}>
      <main>{children}</main>
      {notice && (
        <div role="status" className="scratch-toast copy-toast">
          {notice}
        </div>
      )}
    </Context.Provider>
  )
}
