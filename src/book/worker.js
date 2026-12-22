import { query } from './query.js'
import { tableWriter, convertedWorkbook } from './export.js'
import Papa from 'papaparse'
import { saveCopy } from './save.js'
import { extract } from './extract.js'
import { combine, indices, size } from '../selection.js'
import { key } from './core.js'
import { physical } from '../columns.js'
import { editor, inputValue } from './edit.js'
import { openBook } from './model.js'
let book
async function execute(request) {
  const { action, file, id, format, i, rows, cols, history, cursor } = request
  if (action === 'extract') return extract(book, request)
  if (action === 'open') {
    if (file && file.size > 128e6) throw Error('Workbook exceeds 128 MB')
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid workbook')
    let handle
    if (!request.temporary) {
      const root = await navigator.storage.getDirectory()
      const folder = await (
        await root.getDirectoryHandle('tables', { create: true })
      ).getDirectoryHandle(id, { create: !!file })
      handle = await folder.getFileHandle('original', { create: !!file })
    }
    const src = file || (await handle.getFile())
    if (src.size > 128e6) throw Error('Workbook exceeds 128 MB')
    async function decode() {
      const opened = openBook(new Uint8Array(await src.arrayBuffer()), format)
      opened.ensure(opened.first, format === 'xlsx' ? 100 : 60)
      opened.apply = editor(opened)
      opened.apply(history, cursor)
      return opened
    }
    if (file && handle) {
      // Stage the original while decoding. Commit only after both operations succeed.
      const out = await handle.createWritable()
      try {
        const [opened] = await Promise.all([decode(), out.write(file)])
        await out.close()
        book = opened
      } catch (e) {
        await out.abort().catch(() => {})
        throw e
      }
    } else book = await decode()
    return { first: book.first, sheets: book.sheets.map(({ name, hidden }) => ({ name, hidden })) }
  }
  if (action === 'previewSelection') {
    const { parts, view } = request
    if (size(parts) > 50000) throw Error('Select up to 50,000 cells')
    const cells = book.sheets[i].cells
    return combine([
      {
        parts,
        cols: indices(parts, 1),
        get: (r, c) => inputValue(cells.get(key(r, physical(view, c - 1) + 1))),
      },
    ])
  }
  if (action === 'column') return Papa.unparse(query(book, request), { delimiter: '\t' })
  if (
    [
      'transform',
      'separator',
      'selection',
      'query',
      'values',
      'colors',
      'hasChoice',
      'projection',
      'fit',
    ].includes(action)
  )
    return query(book, request)
  if (['save', 'convert', 'results'].includes(action)) {
    let bytes, stale
    if (action === 'results') {
      const output = query(book, request)
      stale = output.stale
      if (format === 'xlsx') {
        const writer = tableWriter(format)
        writer.append(output.rows)
        bytes = writer.finish()
      } else
        bytes = Papa.unparse(output.rows, {
          delimiter: format === 'csv' ? ',' : '\t',
          escapeFormulae: /^(?:[=@\t\r]|[+-](?!\d+(?:\.\d+)?$))/,
        })
    } else if (action === 'convert') bytes = convertedWorkbook(book)
    else ({ bytes, stale } = saveCopy(book, request.acknowledged))
    if (stale && !request.acknowledged) return { stale }
    const dest = await request.handle.createWritable()
    try {
      await dest.write(bytes)
      await dest.close()
    } catch (e) {
      await dest.abort().catch(() => {})
      throw e
    }
    return {}
  }
  if (action === 'edit') {
    book.apply(history, cursor)
    return book.sheets[i].layout
  }
  if (action === 'view') {
    const { cells } = book.viewport(i, rows, cols, request.cached)
    return { cells }
  }
  if (action === 'load') {
    const s = book.ensure(i, rows)
    return {
      done: s.done,
      count: s.rows.size,
      layout: request.progressOnly && !s.done ? undefined : s.layout,
    }
  }
  throw Error('Unknown workbook request')
}
let chain = Promise.resolve()
onmessage = ({ data }) => {
  chain = chain
    .then(() => execute(data))
    .then((result) => postMessage({ seq: data.seq, result }))
    .catch((e) => postMessage({ seq: data.seq, error: e.message }))
}
