export function lines(text) {
  return text
    .split(/\r\n?|\n/)
    .map((value) => value.trim())
    .filter(Boolean)
}

export function compareLists(lists, deduplicate) {
  const rows = []
  const occurrences = new Map()
  lists.forEach(({ values }, index) => {
    const counts = new Map()
    for (const value of values) {
      const position = counts.get(value) || 0
      if (position && deduplicate) continue
      counts.set(value, position + 1)
      // When keeping duplicates, compare the nth occurrence across lists.
      if (!occurrences.has(value)) occurrences.set(value, [])
      const matches = occurrences.get(value)
      if (!matches[position]) {
        matches[position] = { value, present: new Set() }
        rows.push(matches[position])
      }
      matches[position].present.add(index)
    }
  })
  return rows.map(({ value, present }) => ({
    value,
    missing: lists.filter((_, index) => !present.has(index)).map((list) => list.name),
  }))
}

export function dropDuplicates(text, ignoreCase) {
  const unique = new Map()
  const removed = []
  for (const value of lines(text)) {
    const key = (ignoreCase ? value.toLowerCase() : value).replaceAll('_', '-')
    const row = unique.get(key)
    if (row) {
      row.count++
      removed.push(value)
    } else unique.set(key, { value, count: 1 })
  }
  return { rows: [...unique.values()], removed }
}
