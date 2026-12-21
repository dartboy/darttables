import React from 'react'

export function csvPreview(id, file, { columns, rows }) {
  return {
    file,
    count: rows.length,
    sheet: { id, name: file.name, columns, count: rows.length, source: true, preview: true },
    grid: { rows: rows.map((row, i) => [i + 1, ...row]), total: rows.length },
  }
}

export function Progress({ preview, retry, close }) {
  return preview.error ? (
    <span role="alert">
      {preview.error} <button onClick={retry}>Retry</button> <button onClick={close}>Close</button>
    </span>
  ) : (
    <span className="row-count" data-loading="" aria-live="polite">
      Loading: {preview.count.toLocaleString()} rows
    </span>
  )
}
