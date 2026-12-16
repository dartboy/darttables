import Papa from 'papaparse'

// Decode once across byte boundaries. Keep incomplete quoted records until the next chunk.
export async function* records(file, delimiter) {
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
  const stream = file.stream().pipeThrough(new TextDecoderStream('utf-8', { fatal: true }))
  for await (const chunk of stream) {
    tail += chunk
    if (tail.length >= 1024 * 1024) yield parse(tail, true)
  }
  if (tail) yield parse(tail, false)
}
