// One outstanding scan per workbook keeps a newly selected tab from waiting
// behind a queue of background scans. Share every fourth turn with older tabs.
export function worksheetLoader(api) {
  const scans = new Map()
  const failures = new Map()
  let active,
    timer,
    running = false,
    turns = 0
  function schedule(delay = 0) {
    clearTimeout(timer)
    if (!running && scans.size) timer = setTimeout(scan, delay)
  }
  async function scan() {
    running = true
    const selected = scans.get(active?.i)
    const task = selected && (!selected.layout || ++turns % 4) ? selected : scans.values().next().value
    const { i } = task
    try {
      const result = await api.request('load', { i, rows: task.to, progressOnly: !!task.layout })
      task.count = result.count
      task.done = result.done
      if (result.layout) task.layout = result.layout
      task.to = Math.max(task.to, task.count) + 3000
    } catch (e) {
      task.error = e.message
    }
    running = false
    scans.delete(i)
    if (!task.done && !task.error) scans.set(i, task)
    if (task.error) failures.set(i, { ...task })
    if (active?.i === i) active.show({ ...task })
    schedule(16)
    if (!scans.size && !active) watch.onIdle?.()
  }
  function watch(i, show) {
    active = { i, show }
    if (failures.has(i)) show(failures.get(i))
    else {
      if (!scans.has(i)) scans.set(i, { i, to: 100, count: 0 })
      const task = scans.get(i)
      if (task.layout) show({ ...task })
    }
    schedule()
    return () => {
      active = null
      schedule(16)
    }
  }
  watch.prefetch = (i) => {
    if (!scans.has(i) && !failures.has(i)) scans.set(i, { i, to: 100, count: 0 })
    schedule()
  }
  watch.pending = () => scans.size > 0
  watch.stop = () => {
    clearTimeout(timer)
    active = null
    scans.clear()
    watch.onIdle = null
  }
  return watch
}
