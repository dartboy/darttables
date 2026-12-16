import { execFileSync, spawnSync } from 'node:child_process'
import { readFile, readdir, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 })
const privateFile = process.env.DARTTABLES_DENYLIST || process.env.SMARTTABLES_DENYLIST
const terms = privateFile
  ? (await readFile(privateFile, 'utf8'))
      .split(/\r?\n/)
      .filter(Boolean)
      .map((v) => v.toLowerCase())
  : []
if (process.argv.includes('--release') && !terms.length)
  throw Error('Set DARTTABLES_DENYLIST to an external reviewed term list before release.')
const findings = new Set()
function scan(file, data) {
  // Emscripten creates this virtual directory in the shipped SQLite runtime.
  const text = data.toString().replaceAll('/home/web_user', '')
  if (/(?:\/Users\/|\/home\/|[A-Z]:\\Users\\)[\w.-]+/i.test(text)) findings.add(file + ' personal path')
  if (/-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|ghp_[a-zA-Z0-9]{36}/.test(text))
    findings.add(file + ' credential')
  const lower = text.toLowerCase()
  for (const [index, t] of terms.entries())
    if (lower.includes(t)) findings.add(file + ' private rule ' + (index + 1))
}
const paths = new Set(
  git('ls-files', '--cached', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean),
)
for (const p of await readdir('dist', { recursive: true }))
  if ((await stat('dist/' + p)).isFile()) paths.add('dist/' + p)
const hash = async (p) =>
  createHash('sha256')
    .update(await readFile(p))
    .digest('hex')
const expected = await hash('node_modules/@sqlite.org/sqlite-wasm/dist/sqlite3.wasm')
for (const p of paths) {
  if (/\.(?:xlsx|ods|csv|tsv|sqlite|stb|map|zip)$|\.DS_Store$/i.test(p)) findings.add(p + ' disallowed file')
  if (p.endsWith('.wasm') && (await hash(p)) !== expected) findings.add(p + ' unknown binary')
  scan(p, p)
  scan(p, await readFile(p))
}
if (spawnSync('git', ['rev-parse', '--verify', 'HEAD']).status === 0) {
  scan('history', git('log', '--all', '-m', '-p', '--format=fuller'))
  for (const email of git('log', '--all', '--format=%ae%n%ce').trim().split('\n'))
    if (!/@(users\.noreply\.github\.com|example\.com)$/i.test(email))
      findings.add('Review commit email metadata')
}
if (findings.size) {
  console.error([...findings].join('\n'))
  process.exitCode = 1
} else
  console.log(
    'Checked',
    paths.size,
    'files and available history.',
    terms.length ? 'Private rules enabled.' : 'Public checks only.',
  )
