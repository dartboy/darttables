import { LEFT, RIGHT, MID, TRIM, SUBSTITUTE, ROUND, ROUNDUP, ROUNDDOWN } from '@formulajs/formulajs'
import SSF from 'ssf'
import { address, key } from './core.js'

const unsupported = Symbol('unsupported')
const error = (code) => {
  throw Error(code)
}
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : error('#VALUE!'))
const str = (v) => (typeof v === 'boolean' ? String(v).toUpperCase() : String(v ?? ''))
const lower = (v) => (typeof v === 'string' ? v.toLowerCase() : v)
function compare(a, b, op) {
  a = lower(a)
  b = lower(b)
  return { '=': a === b, '<>': a !== b, '>': a > b, '<': a < b, '>=': a >= b, '<=': a <= b }[op]
}
const precedence = {
  '=': 1,
  '<>': 1,
  '<=': 1,
  '>=': 1,
  '<': 1,
  '>': 1,
  '&': 2,
  '+': 3,
  '-': 3,
  '*': 4,
  '/': 4,
  '^': 5,
}
const reference = /(?:(?:'(?:[^']|'')+'|[\w.]+)!)?\$?[A-Z]{1,3}\$?\d+/i
export function fromODF(s) {
  return s
    .replace(/^(?:of|oooc):/, '')
    .replace(/"(?:[^"]|"")*"|\[([^\]]+)\]|;|(?:COM\.MICROSOFT\.|ORG\.OPENOFFICE\.)/gi, (m, ref) => {
      if (ref)
        return ref
          .split(':')
          .map((p) =>
            p
              .replace(/^\./, '')
              .replace(/^\$(?=.*\.)/, '')
              .replace(/\.(?=\$?[a-z]+\$?\d+$)/i, '!'),
          )
          .join(':')
      return m === ';' ? ',' : m[0] === '"' ? m : ''
    })
}
export function toODF(s) {
  const re = new RegExp(
    '"(?:[^"]|"")*"|' + reference.source + '(?::' + reference.source + ')?(?![\\w(])|,',
    'gi',
  )
  return (
    'of:' +
    s.replace(re, (m) =>
      m[0] === '"'
        ? m
        : m === ','
          ? ';'
          : '[' +
            m
              .split(':')
              .map((p) => (p.includes('!') ? p.replace('!', '.') : '.' + p))
              .join(':') +
            ']',
    )
  )
}
function parseFormula(src) {
  if (src.length > 8192 || !src.startsWith('=')) throw unsupported
  const regex = /"(?:[^"]|"")*"|'(?:[^']|'')+'|\d*\.?\d+(?:e[+-]?\d+)?|[a-z_$][\w.$]*|<>|<=|>=|[^\s]/gi
  const tokens = src.slice(1).match(regex) || []
  let pos = 0
  const peek = () => tokens[pos],
    take = () => tokens[pos++]
  const accept = (t) => peek() === t && !!take()
  function requireToken(t) {
    if (!accept(t)) throw unsupported
  }
  function expr(min = 1) {
    let t = take(),
      node
    if (!t) throw unsupported
    if (t === '(') {
      node = expr()
      requireToken(')')
    } else if (t === '+' || t === '-') node = { op: t, args: [{ literal: 0 }, expr(6)] }
    else if (t.startsWith('"')) node = { literal: t.slice(1, -1).replaceAll('""', '"') }
    else if (!isNaN(+t)) node = { literal: +t }
    else if (accept('(')) {
      const args = []
      if (!accept(')')) {
        do {
          args.push([',', ')'].includes(peek()) ? { literal: '' } : expr())
        } while (accept(','))
        requireToken(')')
      }
      node = { fn: t.toUpperCase().replace(/^(_XLFN\.|_XLWS\.)+/g, ''), args }
    } else if (/^(true|false)$/i.test(t)) node = { literal: t.toUpperCase() === 'TRUE' }
    else {
      let name
      if (accept('!')) {
        name = t.replace(/^'|'$/g, '').replaceAll("''", "'")
        t = take()
      }
      try {
        const start = address(t),
          end = accept(':') ? address(take()) : null
        node = { name, start, end }
      } catch {
        throw unsupported
      }
    }
    while (accept('%')) node = { op: '/', args: [node, { literal: 100 }] }
    while (Object.hasOwn(precedence, peek()) && precedence[peek()] >= min) {
      const op = take()
      node = { op, args: [node, expr(precedence[op] + 1)] }
    }
    return node
  }
  const root = expr()
  if (pos !== tokens.length) throw unsupported
  return root
}
const flat = (v) => (Array.isArray(v) ? v.flat() : [v])
const scalar = (v) => (Array.isArray(v) ? v[0]?.[0] : v)
function matches(v, test) {
  if (typeof test !== 'string') return compare(v, test, '=')
  const [, op = '=', t] = /^(<>|>=|<=|=|>|<)?(.*)$/s.exec(test)
  if (/[?*]/.test(t)) throw unsupported
  return compare(v, t !== '' && !isNaN(+t) && typeof v === 'number' ? +t : t, op)
}
function call(fn, args, date1904) {
  const [a, b, c, d, e, f] = args.map(scalar)
  const all = args.flat(2),
    numbers = all.filter((v) => typeof v === 'number')
  const day = 86400000,
    base = date1904 ? 24107 : 25569
  switch (fn) {
    case 'CONCAT':
    case 'CONCATENATE':
      return all.map(str).join('')
    case 'TEXTJOIN':
      return args
        .slice(2)
        .flat(2)
        .filter((x) => !b || x !== '')
        .map(str)
        .join(str(a))
    case 'LEFT':
    case 'RIGHT':
      return (fn === 'LEFT' ? LEFT : RIGHT)(str(a), num(b ?? 1))
    case 'MID':
      return MID(str(a), num(b), num(c))
    case 'LEN':
      return str(a).length
    case 'TRIM':
      return TRIM(str(a))
    case 'UPPER':
      return str(a).toUpperCase()
    case 'LOWER':
      return str(a).toLowerCase()
    case 'SUBSTITUTE':
      return SUBSTITUTE(str(a), str(b), str(c), d)
    case 'TEXT':
      return SSF.format(str(b), num(a), { date1904 })
    case 'SUM':
      return numbers.reduce((a, b) => a + b, 0)
    case 'AVERAGE':
      return numbers.length ? numbers.reduce((a, b) => a + b) / numbers.length : error('#DIV/0!')
    case 'MIN':
    case 'MAX':
      return numbers.length
        ? numbers.reduce(fn === 'MIN' ? (a, b) => Math.min(a, b) : (a, b) => Math.max(a, b))
        : 0
    case 'COUNT':
      return numbers.length
    case 'COUNTA':
      return all.filter((v) => v !== '').length
    case 'COUNTBLANK':
      return all.filter((v) => v === '').length
    case 'AND':
      return all.every(Boolean)
    case 'OR':
      return all.some(Boolean)
    case 'NOT':
      return !a
    case 'SUMIF':
    case 'SUMIFS':
    case 'COUNTIF':
    case 'COUNTIFS': {
      const sum = fn.startsWith('SUM'),
        pairs = fn === 'SUMIF' ? args.slice(0, 2) : fn === 'SUMIFS' ? args.slice(1) : args
      const values = flat(fn === 'SUMIF' ? (args[2] ?? args[0]) : args[0])
      const criteria = pairs.map((v, i) => (i % 2 ? scalar(v) : flat(v)))
      return values.reduce((total, v, i) => {
        for (let j = 0; j < criteria.length; j += 2)
          if (!matches(criteria[j][i], criteria[j + 1])) return total
        return total + (sum ? (typeof v === 'number' ? v : 0) : 1)
      }, 0)
    }
    case 'INDEX': {
      const arr = args[0]
      return (
        (c === undefined && arr.length === 1 ? arr[0][b - 1] : arr[b - 1]?.[(c ?? 1) - 1]) ?? error('#REF!')
      )
    }
    case 'MATCH':
    case 'VLOOKUP':
    case 'XLOOKUP': {
      const vals = fn === 'VLOOKUP' ? args[1].map((row) => row[0]) : flat(args[1])
      const mode = fn === 'VLOOKUP' ? (d === undefined || d ? 1 : 0) : fn === 'MATCH' ? (c ?? 1) : 0
      if (fn === 'XLOOKUP' && (e || (f && f !== 1))) throw unsupported
      let i = vals.findIndex((v) => compare(v, a, '='))
      if (i < 0 && mode) i = vals.findLastIndex((v) => compare(v, a, mode === 1 ? '<=' : '>='))
      if (i < 0) return fn === 'XLOOKUP' && d !== undefined ? d : error('#N/A')
      return fn === 'MATCH'
        ? i + 1
        : fn === 'VLOOKUP'
          ? (args[1][i][c - 1] ?? error('#REF!'))
          : (flat(args[2])[i] ?? error('#N/A'))
    }
    case 'ROUND':
    case 'ROUNDUP':
    case 'ROUNDDOWN':
      return { ROUND, ROUNDUP, ROUNDDOWN }[fn](num(a), num(b ?? 0))
    case 'ABS':
      return Math.abs(num(a))
    case 'INT':
      return Math.floor(num(a))
    case 'MOD':
      return num(b) ? num(a) - num(b) * Math.floor(num(a) / num(b)) : error('#DIV/0!')
    case 'VALUE':
      return num(str(a).replaceAll(',', '').replace(/%$/, '')) / (str(a).endsWith('%') ? 100 : 1)
    case 'DATE':
      return Date.UTC(num(a) + (num(a) < 1900 ? 1900 : 0), num(b) - 1, num(c)) / day + base
    case 'YEAR':
    case 'MONTH':
    case 'DAY': {
      const date = new Date((num(a) - base) * day)
      return fn === 'YEAR'
        ? date.getUTCFullYear()
        : fn === 'MONTH'
          ? date.getUTCMonth() + 1
          : date.getUTCDate()
    }
    case 'TODAY':
    case 'NOW': {
      const now = new Date(),
        serial = (now.getTime() - now.getTimezoneOffset() * 60000) / day + base
      return fn === 'NOW' ? serial : Math.floor(serial)
    }
    default:
      throw unsupported
  }
}
function binary(op, a, b) {
  if (precedence[op] === 1) return compare(a, b, op)
  if (op === '&') return str(a) + str(b)
  a = num(a)
  b = num(b)
  if (op === '/' && !b) error('#DIV/0!')
  return { '+': a + b, '-': a - b, '*': a * b, '/': a / b, '^': a ** b }[op]
}
export function calculations(book) {
  const results = new Map(),
    dependents = new Map(),
    visiting = new Set()
  function invalidate(ids) {
    const queue = new Set(ids)
    for (const id of queue) {
      results.delete(id)
      for (const child of dependents.get(id) || []) queue.add(child)
      dependents.delete(id)
    }
  }
  let budget
  function calculate(i, r, c) {
    const id = i + ':' + key(r, c)
    if (results.has(id)) return results.get(id)
    const cell = book.ensure(i, r).cells.get(key(r, c))
    if (!cell?.formula) return cell?.type === 'e' ? { ...cell, error: cell.value } : cell
    if (cell.special) return { ...cell, stale: true }
    if (visiting.has(id)) error('#CIRC!')
    if (!visiting.size) budget = 500000
    visiting.add(id)
    function read(j, y, x) {
      if (--budget < 0) throw unsupported
      const ref = j + ':' + key(y, x)
      if (!dependents.has(ref)) dependents.set(ref, new Set())
      dependents.get(ref).add(id)
      const v = calculate(j, y, x)
      if (v?.stale) throw unsupported
      if (v?.error) error(v.error)
      return v?.value ?? ''
    }
    function evaluate(node) {
      if ('literal' in node) return node.literal
      if (node.start) {
        const j =
          node.name === undefined ? i : book.sheets.findIndex((s) => lower(s.name) === lower(node.name))
        if (j < 0) error('#REF!')
        const [a, b] = node.start
        if (!node.end) return read(j, a, b)
        const [y, x] = node.end
        if ((Math.abs(y - a) + 1) * (Math.abs(x - b) + 1) > budget) throw unsupported
        return Array.from({ length: Math.abs(y - a) + 1 }, (_, u) =>
          Array.from({ length: Math.abs(x - b) + 1 }, (_, v) =>
            read(j, Math.min(a, y) + u, Math.min(b, x) + v),
          ),
        )
      }
      const { fn, op, args } = node
      if (fn === 'IF') return evaluate(args[scalar(evaluate(args[0])) ? 1 : 2] ?? { literal: false })
      if (fn === 'IFS') {
        for (let k = 0; k < args.length; k += 2) if (scalar(evaluate(args[k]))) return evaluate(args[k + 1])
        error('#N/A')
      }
      if (fn === 'IFERROR') {
        try {
          return evaluate(args[0])
        } catch (e) {
          if (e === unsupported || e.message === '#CIRC!') throw e
          return evaluate(args[1])
        }
      }
      const vs = args.map(evaluate)
      const value = op ? binary(op, ...vs.map(scalar)) : call(fn, vs, book.date1904)
      if (value instanceof Error) error('#VALUE!')
      if (typeof value === 'number' && !Number.isFinite(value)) error('#NUM!')
      if (typeof value === 'string' && value.length > 32767) error('#VALUE!')
      return value
    }
    let result
    try {
      const value = evaluate(parseFormula(cell.formula))
      if (Array.isArray(value) || value === undefined) throw unsupported
      result = { ...cell, value, changed: cell.changed || cell.value !== value }
    } catch (e) {
      result = e.message?.startsWith('#')
        ? { ...cell, value: e.message, error: e.message, changed: true }
        : { ...cell, stale: true }
    } finally {
      visiting.delete(id)
    }
    results.set(id, result)
    return result
  }
  return { calculate, invalidate, results }
}
