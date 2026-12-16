import api from './workflowApi.js?raw'
import { transform } from 'sucrase'
import { init, parse } from 'es-module-lexer'
export async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('')
}
export async function load(modules, file) {
  await init
  const urls = new Map(),
    versions = {}
  function blob(code) {
    return URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
  }
  urls.set('darttables', blob(api))
  async function resolve(name, path = []) {
    if (urls.has(name)) return urls.get(name)
    if (path.includes(name))
      throw Error('WF-102 Circular dependency. Remove an import from ' + [...path, name].join(' → '))
    if (!Object.hasOwn(modules, name)) throw Error('WF-101 Install missing file ' + name)
    const text = modules[name]
    versions[name] = await digest(text)
    let code = transform(text, { transforms: ['typescript'] }).code
    const [imports] = parse(code)
    for (const item of imports.reverse()) {
      // Keep previously installed workflows runnable without editing their source.
      const specifier = item.specifier === 'smarttables' ? 'darttables' : item.specifier
      if (
        item.type !== 'static' ||
        !specifier ||
        !(specifier === 'darttables' || /^\.\/[\w .-]+\.ts$/.test(specifier))
      )
        throw Error('WF-103 Use static sibling .ts imports or darttables')
      const url = await resolve(specifier.replace(/^\.\//, ''), [...path, name])
      code = code.slice(0, item.start) + url + code.slice(item.end)
    }
    urls.set(name, blob(code))
    return urls.get(name)
  }
  try {
    const url = await resolve(file)
    const { default: def } = await import(/* @vite-ignore */ url)
    if (!def?.id || !def.name || !def.sources || !def.outputs?.tables || typeof def.run !== 'function')
      throw Error('WF-104 Define id, name, sources, outputs.tables and run')
    if (def.api !== undefined && ![0, 1, 2].includes(def.api)) throw Error('WF-105 Use API version 2')
    if (!def.tests?.length) throw Error('WF-106 Include at least one test')
    for (const test of def.tests) await test()
    return { def, versions }
  } catch (e) {
    throw Error(
      file +
        ' • ' +
        (e.message?.includes('WF-')
          ? e.message
          : 'WF-100 Check module syntax, named exports and tests. ' + e.message),
    )
  } finally {
    for (const url of urls.values()) URL.revokeObjectURL(url)
  }
}
