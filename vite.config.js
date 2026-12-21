import { readFileSync } from 'node:fs'
const headers = Object.fromEntries(
  readFileSync('public/_headers', 'utf8')
    .split('/sw.js')[0]
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => {
      const i = line.indexOf(':')
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()]
    }),
)
export default {
  base: './',
  worker: { format: 'es' },
  optimizeDeps: {
    include: ['@formulajs/formulajs', 'ssf', 'saxes', 'fflate'],
    exclude: ['@sqlite.org/sqlite-wasm'],
  },
  server: {
    headers: Object.fromEntries(Object.entries(headers).filter(([key]) => key.startsWith('Cross-Origin-'))),
    host: '127.0.0.1',
    fs: { allow: [process.cwd()] },
  },
  preview: { headers },
}
