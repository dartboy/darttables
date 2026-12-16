import React, { useState, useEffect } from 'react'
import { job } from '../jobs.js'
import { letter } from './core.js'
export default function Snapshot({ api, book, i, sel, source, close, perform, add, go, onSnapshot }) {
  const [index, setIndex] = useState(i)
  const [r, c, y, x] = sel,
    selected = r !== y || c !== x
  const [area, setArea] = useState(
    selected ? letter(Math.min(c, x)) + Math.min(r, y) + ':' + letter(Math.max(c, x)) + Math.max(r, y) : '',
  )
  const [header, setHeader] = useState(selected ? Math.min(r, y) : 1),
    [raw, setRaw] = useState(false)
  const [preview, show] = useState(),
    [error, fail] = useState('')
  const args = { i: index, area, header, raw }
  useEffect(() => {
    let live = true
    if (!area)
      api
        .request('load', { i: index })
        .then(
          ({
            layout: {
              end: [row, col],
            },
          }) => {
            if (live) setArea('A1:' + letter(col) + row)
          },
        )
        .catch((e) => fail(e.message))
    return () => {
      live = false
    }
  }, [index])
  useEffect(() => {
    let live = true
    show(null)
    fail('')
    if (area)
      api
        .request('extract', { ...args, preview: true })
        .then((v) => {
          if (live) show(v)
        })
        .catch((e) => {
          if (live) fail(e.message)
        })
    return () => {
      live = false
    }
  }, [index, area, header, raw, book.cursor, book.history])
  function create() {
    perform('Creating snapshot', async () => {
      const { rows, stale } = await api.request('extract', args)
      if (
        stale &&
        !confirm(
          'Some formula results may be stale or missing. Include these cached results in the snapshot?',
        )
      )
        return
      const id = crypto.randomUUID()
      const meta = await job({ action: 'import', target: id, rows }).catch(async (e) => {
        await job({ action: 'remove', sheet: { id } }).catch(() => {})
        throw e
      })
      const sheet = {
        ...meta,
        id,
        name: book.sheets[index].name,
        source,
        closed: source,
        imported: Date.now(),
      }
      if (onSnapshot) {
        try {
          onSnapshot(sheet)
        } catch (e) {
          await job({ action: 'remove', sheet: { id } }).catch(() => {})
          throw e
        }
        close()
        return
      }
      close()
      add(sheet, !source)
      if (source) go('Sources')
    })
  }
  return (
    <section className="snapshot">
      <div className="tools">
        <strong>{source ? 'Add to Sources' : 'Open as table'}</strong>
        <select
          aria-label="Worksheet"
          value={index}
          onChange={(e) => {
            setArea('')
            setHeader(1)
            setIndex(+e.target.value)
          }}
        >
          {book.sheets.map(
            (s, j) =>
              !s.hidden && (
                <option key={j} value={j}>
                  {s.name}
                </option>
              ),
          )}
        </select>
        <label>
          Range <input size={14} value={area} onChange={(e) => setArea(e.target.value)} />
        </label>
        <label>
          Header row{' '}
          <input type="number" min="1" value={header} onChange={(e) => setHeader(+e.target.value)} />
        </label>
        <label>
          <input type="checkbox" checked={raw} onChange={(e) => setRaw(e.target.checked)} /> Raw values
        </label>
        <button disabled={!preview} onClick={create}>
          Create snapshot
        </button>
        <button onClick={close}>Cancel</button>
      </div>
      {error ||
        (!preview ? (
          'Preparing preview…'
        ) : (
          <>
            <small>
              Preview of the first 10 columns and 5 data rows. Later workbook edits won’t change this
              snapshot.
            </small>
            <table>
              <tbody>
                {preview.rows.map((row, a) => (
                  <tr key={a}>{row.map((v, b) => (a ? <td key={b}>{v}</td> : <th key={b}>{v}</th>))}</tr>
                ))}
              </tbody>
            </table>
          </>
        ))}
    </section>
  )
}
