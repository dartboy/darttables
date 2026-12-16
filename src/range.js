import Papa from 'papaparse'

export function bounds([r, c, y, x]) {
  return [Math.min(r, y), Math.min(c, x), Math.max(r, y), Math.max(c, x)]
}

export function rangeText(range, value) {
  const [top, left, bottom, right] = bounds(range)
  const data = []
  for (let r = top; r <= bottom; r++) {
    const row = []
    for (let c = left; c <= right; c++) row.push(value(r, c) ?? '')
    data.push(row)
  }
  return Papa.unparse(data, { delimiter: '\t' })
}

export function selectionStyle(range, row, col, endRow = row, endCol = col, whole = false, anchor = range) {
  if (!range) return {}
  const [top, left, bottom, right] = bounds(range)
  if (row > bottom || col > right || endRow < top || endCol < left) return {}
  const active = !whole && row === anchor[0] && col === anchor[1]
  const edges = []
  if (active) edges.push('0 0 0 1px')
  else {
    if (!whole && row <= top) edges.push('0 1px')
    if (endRow >= bottom) edges.push('0 -1px')
    if (col <= left) edges.push('1px 0')
    if (endCol >= right) edges.push('-1px 0')
  }
  return {
    boxShadow: edges
      .map((e) => 'inset ' + e + ' var(--selection-edge)')
      .concat(
        'inset 0 0 0 100vmax color-mix(in srgb, var(--accent) ' + (active ? 22 : 12) + '%, transparent)',
      )
      .join(','),
  }
}

// Start the clipboard write during the key gesture even when a worker supplies the text.
export async function writeCopy(load, fail, notify) {
  try {
    const result = Promise.resolve(load())
    if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      const data = result.then(({ text }) => new Blob([text], { type: 'text/plain' }))
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': data })])
    } else {
      const { text } = await result
      if (!navigator.clipboard?.writeText) throw Error('Clipboard unavailable')
      await navigator.clipboard.writeText(text)
    }
    notify(await result)
    return true
  } catch (error) {
    fail(error.message || 'Clipboard unavailable')
    return false
  }
}
