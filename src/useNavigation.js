import { useLayoutEffect, useState, useRef } from 'react'
import { workflowTab } from './workflowState.js'
import { documentRoute, resolveRoute, routeHash } from './routes.js'

export function useNavigation(ref, update) {
  const [route, setRoute] = useState(() => resolveRoute(location.hash, ref.current))
  const worksheets = useRef(new Map())
  const lastTable = useRef()
  function navigate(next, replace = false) {
    const hash = routeHash(next)
    if (replace || hash !== location.hash) history[replace ? 'replaceState' : 'pushState'](null, '', hash)
    if (next.page === 'Workbook') {
      if (next.index != null) worksheets.current.set(next.active, next.index)
      else if (next.active) lastTable.current = next.active
      if (next.active !== ref.current.active) update({ active: next.active })
    }
    setRoute(next)
  }
  function openDocument(id = ref.current.active, replace = false) {
    navigate(documentRoute(ref.current, id, worksheets.current.get(id)), replace)
  }
  function go(page) {
    if (page === 'Workbook') return openDocument()
    navigate({ page, tab: workflowTab(ref.current,page) })
  }
  useLayoutEffect(() => {
    const restore = () => navigate(resolveRoute(location.hash, ref.current), true)
    restore()
    window.addEventListener('popstate', restore)
    window.addEventListener('hashchange', restore)
    return () => {
      window.removeEventListener('popstate', restore)
      window.removeEventListener('hashchange', restore)
    }
  }, [])
  return { route, navigate, go, openDocument, lastTable: lastTable.current }
}
