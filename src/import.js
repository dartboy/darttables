import Papa from 'papaparse'

// Plain TSV and spreadsheet TSV overlap. Treat "title" as literal until
// quoted headers, escaped quotes or embedded separators indicate escaping.
// Inspect only complete lines, and start decoding at the evidence row so
// earlier values are identical regardless of preview and stream batch sizes.
function detectTSV(text, partial, header) {
  const end = partial ? text.lastIndexOf('\n') + 1 : text.length
  const start = /(?:^|[\t\n])"/g
  while (start.exec(text) && start.lastIndex <= end) {
    const pos = start.lastIndex
    const close = text.indexOf('"', pos)
    const open = close < 0 || close >= end
    const value = text.slice(pos, open ? end : close)
    if (
      (header && pos === 1 && text.startsWith('\t"', close + 1)) ||
      (!open && text[close + 1] === '"') ||
      value.includes('\t') ||
      value.includes('\n')
    ) {
      return { quoted: true, offset: text.lastIndexOf('\n', pos - 1) + 1 }
    }
    // A quote followed by ordinary text is punctuation, e.g. "Cowboy" Eddie.
    if (open || (close + 1 < end && !/[\t\r\n]/.test(text[close + 1]))) return { quoted: false }
  }
}

// Decode once across byte boundaries. Keep incomplete quoted records until the next chunk.
export async function* records(file, delimiter, preview = false) {
  const parser = new Papa.Parser({ delimiter, newline: '\n' })
  const raw = new Papa.Parser({ delimiter, newline: '\n', fastMode: true })
  let quotes = delimiter === '\t' ? undefined : true
  let header = true
  let tail = ''
  function parse(text, partial) {
    let prefix = []
    if (quotes === undefined) {
      const mode = detectTSV(text, partial, header)
      quotes = mode?.quoted
      if (mode?.offset) {
        prefix = raw.parse(text.slice(0, mode.offset), 0, true).data
        text = text.slice(mode.offset)
      }
    }
    const { data, errors, meta } = (quotes ? parser : raw).parse(text, 0, partial)
    if (errors.length) throw Error(errors[0].message)
    if (meta.cursor) header = false
    tail = text.slice(meta.cursor)
    return (prefix.length ? prefix.concat(data) : data)
      .map((row) => {
        const i = row.length - 1
        if (row[i].endsWith('\r')) row[i] = row[i].slice(0, -1)
        return row
      })
      .filter((row) => row.length !== 1 || row[0] !== '')
  }
  // Switch back to bulk parsing after the header and first page, even for wide rows.
  let needed = preview ? 101 : 0
  const stream = file.stream().pipeThrough(new TextDecoderStream('utf-8', { fatal: true }))
  for await (const chunk of stream) {
    tail += chunk
    if (tail.length >= (needed > 0 ? 16384 : 1024 * 1024)) {
      const batch = parse(tail, true)
      needed -= batch.length
      if (batch.length) yield batch
    }
  }
  if (tail) yield parse(tail, false)
}
