import { Inflate } from 'fflate'
import { SaxesParser } from 'saxes'

export const limit = (n, max = 1048576) => {
  if (!Number.isSafeInteger(n) || n < 1 || n > max) throw Error('Invalid or oversized spreadsheet dimension')
  return n
}
export function letter(n) {
  let s = ''
  while (n > 0) {
    n--
    s = String.fromCharCode(65 + (n % 26)) + s
    n = Math.floor(n / 26)
  }
  return s
}
export function address(id) {
  const m = /^\$?([a-z]{1,3})\$?(\d+)$/i.exec(id)
  if (!m) throw Error('Expected a cell reference like A1')
  let c = 0
  for (const x of m[1].toUpperCase()) c = c * 26 + x.charCodeAt(0) - 64
  return [limit(+m[2]), limit(c, 16384)]
}
export function range(s) {
  const [a, b, ...rest] = s.split(':')
  if (rest.length) throw Error('Invalid range')
  const [r, c] = address(a),
    [y, x] = address(b || a)
  return [Math.min(r, y), Math.min(c, x), Math.max(r, y), Math.max(c, x)]
}
export const key = (r, c) => (r - 1) * 16384 + c
export function sheet(name, path, hidden = false) {
  return {
    name,
    path,
    hidden,
    cells: new Map(),
    rows: new Map(),
    layout: { height: 24, width: 100, h: [], w: [], freeze: [0, 0], merges: [], end: [1, 1] },
    rules: [],
  }
}
export function put(s, r, c, cell) {
  limit(r)
  limit(c, 16384)
  if (s.cells.size >= 1500000) throw Error('Worksheet exceeds 1.5 million cells')
  s.cells.set(key(r, c), cell)
  const end = s.layout.end
  end[0] = Math.max(end[0], r)
  end[1] = Math.max(end[1], c)
}
// Keep SAX state between viewport requests. Offsets are UTF-16 indices for lossless patches.
export function scanner(xml, open, close = () => {}, text = () => {}, fragment = false) {
  const p = new SaxesParser({ fragment })
  let pos = 0,
    depth = 0
  p.on('doctype', () => {
    throw Error('Document types are unsupported')
  })
  p.on('opentag', (t) => {
    if (++depth > 128) throw Error('Excessive XML depth')
    open(t.name.split(':').pop(), t.attributes, xml.lastIndexOf('<', p.position - 1), p.position, t.name)
  })
  p.on('closetag', (t) => {
    depth--
    close(t.name.split(':').pop(), p.position, t.attributes, t.name)
  })
  p.on('text', text)
  p.on('cdata', text)
  return (until = () => false) => {
    while (pos < xml.length && !until()) {
      const start = pos
      pos = Math.min(pos + 32768, xml.length)
      p.write(xml.slice(start, pos))
      if (pos === xml.length) p.close()
    }
    return pos === xml.length
  }
}
export function parse(...args) {
  scanner(...args)()
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1
  return i
})
// Index the central directory once. Inflate only requested parts, checking actual output too.
export function archive(bytes) {
  if (bytes.length > 128e6) throw Error('Workbook exceeds 128 MB')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const u16 = (i) => view.getUint16(i, true),
    u32 = (i) => view.getUint32(i, true)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let e = bytes.length - 22
  while (e >= 0 && e >= bytes.length - 65557 && u32(e) !== 0x06054b50) e--
  if (e < 0 || e < bytes.length - 65557 || e + 22 + u16(e + 20) !== bytes.length)
    throw Error('Invalid archive or password-protected workbook')
  const parts = new Map()
  let pos = u32(e + 16),
    size = 0
  for (let i = 0; i < limit(u16(e + 10), 4096); i++) {
    if (u32(pos) !== 0x02014b50 || u16(pos + 8) & 1) throw Error('Invalid or encrypted workbook')
    const n = u16(pos + 28),
      name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + n))
    const at = u32(pos + 42),
      len = u32(pos + 24),
      compressed = u32(pos + 20),
      method = u16(pos + 10)
    const start = at + 30 + u16(at + 26) + u16(at + 28)
    if (
      u16(at + 6) & 1 ||
      u16(at + 8) !== method ||
      decoder.decode(bytes.subarray(at + 30, at + 30 + u16(at + 26))) !== name
    )
      throw Error('Inconsistent archive entry')
    if (
      parts.has(name) ||
      /^(?:\/|__proto__$|constructor$)|\\|(?:^|\/)\.\.(?:\/|$)/.test(name) ||
      u32(at) !== 0x04034b50 ||
      start + compressed > u32(e + 16) ||
      ![0, 8].includes(method) ||
      len > 160e6 ||
      (size += len) > 256e6
    )
      throw Error('Unsafe or oversized workbook archive')
    parts.set(name, { len, method, crc: u32(pos + 16), data: bytes.subarray(start, start + compressed) })
    pos += 46 + n + u16(pos + 30) + u16(pos + 32)
  }
  function read(name) {
    const part = parts.get(name)
    if (!part) throw Error('Missing workbook part ' + name)
    const { len, method, data, crc } = part
    const out = new Uint8Array(len)
    let offset = 0
    function write(chunk) {
      if (offset + chunk.length > len) throw Error('Invalid expanded size')
      out.set(chunk, offset)
      offset += chunk.length
    }
    if (method === 0) write(data)
    else {
      const stream = new Inflate(write)
      for (let i = 0; i < data.length; i += 8192)
        stream.push(data.subarray(i, i + 8192), i + 8192 >= data.length)
    }
    let hash = -1
    for (let i = 0; i < out.length; i++) hash = crcTable[(hash ^ out[i]) & 255] ^ (hash >>> 8)
    if (offset !== len || ~hash >>> 0 !== crc) throw Error('Damaged workbook part')
    return out
  }
  return {
    parts,
    read,
    xml: (name, optional = false) => (optional && !parts.has(name) ? '' : decoder.decode(read(name))),
  }
}
