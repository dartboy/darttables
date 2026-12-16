export function client() {
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  const pending = new Map()
  let seq = 0
  function close(reason = 'Workbook closed') {
    worker.terminate()
    for (const p of pending.values()) p.reject(Error(reason))
    pending.clear()
  }
  worker.onerror = (e) => close(e.message)
  worker.onmessage = ({ data: { seq, result, error } }) => {
    const p = pending.get(seq)
    pending.delete(seq)
    if (error) p.reject(Error(error))
    else p.resolve(result)
  }
  return {
    close,
    request: (action, args = {}) =>
      new Promise((resolve, reject) => {
        pending.set(++seq, { resolve, reject })
        worker.postMessage({ ...args, action, seq })
      }),
  }
}
