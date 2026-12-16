import { useRef } from 'react'

// Each strip or grid owns its drag so drops cannot cross tables.
export function useReorder(move) {
  const drag = useRef(null)
  function clear() {
    drag.current?.target?.removeAttribute('data-insert')
    drag.current = null
  }
  return (index) => ({
    draggable: true,
    onDragStart(e) {
      if (
        e.target.closest('input,.tab-close,.width-grip,.wf-resize,.filter-header button:not(.column-label)')
      ) {
        e.preventDefault()
        return
      }
      drag.current = { index }
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('application/x-darttables-index', String(index))
    },
    onDragOver(e) {
      const current = drag.current
      if (!current) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      current.target?.removeAttribute('data-insert')
      current.target = e.currentTarget
      if (index !== current.index) current.target.dataset.insert = index < current.index ? 'before' : 'after'
    },
    onDragLeave(e) {
      if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.removeAttribute('data-insert')
    },
    onDrop(e) {
      if (!drag.current) return
      e.preventDefault()
      e.stopPropagation()
      const from = drag.current.index
      clear()
      if (from !== index) move(from, index)
    },
    onDragEnd: clear,
  })
}
