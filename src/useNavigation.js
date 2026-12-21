import { readRuns } from './jobs.js'
import { useLayoutEffect, useState, useRef } from 'react'
import { workflowTab } from './workflowState.js'
import { documentRoute, resolveRoute, routeHash } from './routes.js'

export function useNavigation(ref, update, publish, fail) {
  const [route, setRoute] = useState(() => resolveRoute(location.hash, ref.current))
  const worksheets = useRef(new Map())
  const lastTable = useRef()
  const navigation = useRef(0)
  async function refreshRuns(request) {
    const previous = ref.current.runs
    try {
      const runs = await readRuns()
      // Other tabs can only append. A local save or deletion supersedes this read.
      if (request === navigation.current && previous === ref.current.runs && runs.length > previous.length)
        publish({ runs })
    } catch (error) {
      if (request === navigation.current) fail('Could not load workflow history. ' + error.message)
    }
  }
  function navigate(next, replace = false, refreshed = false) {
    const request = ++navigation.current
    if (
      !refreshed &&
      !next.run &&
      (['History', 'Settings'].includes(next.page) || ref.current.catalog?.[next.page])
    )
      refreshRuns(request)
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
  function pageRoute(page) {
    const state = ref.current
    return page === 'Workbook'
      ? documentRoute(state, state.active, worksheets.current.get(state.active))
      : { page, tab: workflowTab(state, page) }
  }
  function go(page) {
    navigate(pageRoute(page))
  }
  function pageHref(page) {
    return routeHash(pageRoute(page))
  }
  useLayoutEffect(() => {
    const restore = async () => {
      const hash = location.hash
      // A pasted link can refer to a run that this tab has never seen.
      if (hash.startsWith('#/history/') || hash.includes('/runs/')) {
        const request = ++navigation.current
        await refreshRuns(request)
        if (request !== navigation.current || hash !== location.hash) return
        navigate(resolveRoute(hash, ref.current), true, true)
      } else navigate(resolveRoute(hash, ref.current), true)
    }
    navigate(resolveRoute(location.hash, ref.current), true, true)
    window.addEventListener('popstate', restore)
    window.addEventListener('hashchange', restore)
    return () => {
      window.removeEventListener('popstate', restore)
      window.removeEventListener('hashchange', restore)
    }
  }, [])
  return { route, navigate, go, pageHref, openDocument, navigation, lastTable: lastTable.current }
}
