import Papa from 'papaparse'

// Decode once across byte boundaries. Keep incomplete quoted records until the next chunk.
export async function* records(file, delimiter, preview = false) {
  const parser = new Papa.Parser({ delimiter, newline: '\n' })
  let tail = ''
  function parse(text, partial) {
    const { data, errors, meta } = parser.parse(text, 0, partial)
    if (errors.length) throw Error(errors[0].message)
    tail = text.slice(meta.cursor)
    return data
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
