import { worksheetLoader } from './loading.js'
export function client() {
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  const pending = new Map()
  let seq = 0,
    closed
  function close(reason = 'Workbook closed') {
    closed = Error(reason)
    api.loadSheet.stop()
    worker.terminate()
    for (const p of pending.values()) p.reject(Error(reason))
    pending.clear()
  }
  worker.onerror = (e) => close(e.message)
  worker.onmessage = ({ data: { seq, result, error } }) => {
    const p = pending.get(seq)
    if (!p) return
    pending.delete(seq)
    if (error) p.reject(Error(error))
    else p.resolve(result)
  }
  const api = {
    close,
    request: (action, args = {}) =>
      new Promise((resolve, reject) => {
        if (closed) return reject(closed)
        pending.set(++seq, { resolve, reject })
        worker.postMessage({ ...args, action, seq })
      }),
  }
  api.loadSheet = worksheetLoader(api)
  return api
}
