const encoder = new TextEncoder()
const chunkSize = 8 * 1024 * 1024
// Verify each part before replacing the active workspace, using bounded memory even for GB files.
async function checksum(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
}
async function writePart(out, bytes) {
  await out.write(await checksum(bytes))
  await out.write(bytes)
}
function ids(state) {
  const list = [
    ...Object.values(state.workflowTables || {}).flatMap(Object.values),
    ...state.sheets,
    ...(state.books || []),
    ...state.runs.flatMap((r) => r.outputs),
  ].map((s) => s.id)
  if (list.some((id) => !/^[0-9a-f-]{36}$/.test(id))) throw Error('Invalid dataset identifier')
  return new Set(list)
}
async function* walk(dir, path = '') {
  for await (const [key, h] of dir.entries()) {
    if (h.kind === 'directory') yield* walk(h, path + key + '/')
    else yield [path + key, await h.getFile()]
  }
}
export async function backup(handle, state) {
  const out = await handle.createWritable()
  async function header(obj) {
    const bytes = encoder.encode(
      JSON.stringify(obj, (key, v) => (v instanceof RegExp ? { __stRegex: v.source, flags: v.flags } : v)),
    )
    if (bytes.length > 64e6) throw Error('Workspace metadata exceeds the backup format limit.')
    await out.write(String(bytes.length).padStart(10, '0'))
    await writePart(out, bytes)
  }
  try {
    await header({ format: 'DartTables-1', state: { ...state, scratch: undefined, csvComparison: undefined } })
    const root = await navigator.storage.getDirectory()
    for (const id of ids(state)) {
      const folder = await (await root.getDirectoryHandle('tables')).getDirectoryHandle(id)
      for await (const [path, file] of walk(folder)) {
        await header({ id, path, size: file.size })
        for (let offset = 0; offset < file.size; offset += chunkSize)
          await writePart(out, await file.slice(offset, offset + chunkSize).arrayBuffer())
      }
    }
    await header({ end: true })
    await out.close()
  } catch (e) {
    await out.abort().catch(() => {})
    throw e
  }
}
export async function restore(file) {
  let at = 0
  async function part(n) {
    const expected = new Uint8Array(await file.slice(at, at + 32).arrayBuffer())
    const bytes = await file.slice(at + 32, at + 32 + n).arrayBuffer()
    at += 32 + n
    const actual = await checksum(bytes)
    if (bytes.byteLength !== n || actual.some((b, i) => b !== expected[i]))
      throw Error('Damaged or incomplete backup')
    return bytes
  }
  async function header() {
    const n = Number(await file.slice(at, at + 10).text())
    if (!Number.isSafeInteger(n) || n < 1 || n > 64e6) throw Error('Invalid backup header')
    at += 10
    const obj = JSON.parse(new TextDecoder().decode(await part(n)), (key, v) =>
      v?.__stRegex ? new RegExp(v.__stRegex, v.flags) : v,
    )
    return obj
  }
  const { format, state } = await header()
  if (format !== 'DartTables-1' && format !== 'SmartTables-1') throw Error('Unsupported backup')
  const mapping = new Map([...ids(state)].map((id) => [id, crypto.randomUUID()]))
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('tables', { create: true })
  const found = new Set()
  try {
    while (true) {
      const { id, path, size, end } = await header()
      if (end) break
      if (!mapping.has(id) || !Number.isSafeInteger(size) || size < 0 || at + size > file.size)
        throw Error('Invalid backup entry')
      const parts = path.split('/')
      if (parts.some((p) => !p || p === '.' || p === '..')) throw Error('Invalid path')
      let dir = await root.getDirectoryHandle(mapping.get(id), { create: true })
      const name = parts.pop()
      for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
      const handle = await dir.getFileHandle(name, { create: true })
      const out = await handle.createWritable()
      try {
        for (let offset = 0; offset < size; offset += chunkSize)
          await out.write(await part(Math.min(size - offset, chunkSize)))
        await out.close()
      } catch (e) {
        await out.abort().catch(() => {})
        throw e
      }
      found.add(id)
    }
    if (found.size !== mapping.size || at !== file.size) throw Error('Incomplete backup')
    for (const s of [
      ...Object.values(state.workflowTables || {}).flatMap(Object.values),
      ...state.sheets,
      ...(state.books || []),
      ...state.runs.flatMap((r) => r.outputs),
    ])
      s.id = mapping.get(s.id)
    for (const binding of Object.values(state.bindings || {}))
      for (const role of Object.keys(binding)) binding[role] = mapping.get(binding[role])
    for (const run of state.runs) for (const s of run.sources) s.id = mapping.get(s.id) ?? s.id
    state.active = mapping.get(state.active)
    return state
  } catch (e) {
    for (const id of mapping.values()) await root.removeEntry(id, { recursive: true }).catch(() => {})
    throw e
  }
}
