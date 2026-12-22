// Count first installations, independent of how many shortcuts remain visible.
export function pinState(state, catalog = state.catalog || {}) {
  // Bundled module names cannot collide with installable .ts files.
  const bundled = (file) => file.startsWith('@') && !file.endsWith('.ts')
  const installed = [...(state.installed || [])]
  const pins = [...(state.pins || [])]
  for (const [file, w] of Object.entries(catalog)) {
    if (w.error || installed.includes(file)) continue
    installed.push(file)
    if (bundled(file) || installed.filter((f) => !bundled(f)).length <= 5) pins.push(file)
  }
  return { installed, pins }
}

export function runFile(run) {
  // The loader records the entry module before resolving its dependencies.
  return run.file ?? Object.keys(run.versions || {})[0]
}

export function linkedRoles(state, id) {
  return Object.entries(state.bindings || {}).flatMap(([file, roles]) =>
    Object.entries(roles)
      .filter(([, value]) => value === id)
      .map(([role]) => {
        const workflow = state.catalog?.[file],
          spec = workflow?.sources?.[role]
        return { file, role, spec, label: (workflow?.name || file) + ' / ' + (spec?.label || role) }
      }),
  )
}

export function assignSource(state, file, role, id) {
  return sharedBindings(state.catalog || {}, {
    ...state.bindings,
    [file]: { ...state.bindings?.[file], [role]: id },
  })
}

// Resolve pending assignments through the same sharing graph as committed
// sheets. Even two still-empty roles may refer to the same source.
export function workflowSourceTasks(state, file, tasks) {
  const pending = new Map()
  for (const task of tasks) {
    if (!task.assignment) continue
    const { file: owner, role, replace } = task.assignment
    const links = sharedBindings(state.catalog, { [owner]: { [role]: task.id } })
    for (const key of Object.keys(links[file] || {})) pending.set(key, task)
    if (replace)
      for (const [key, id] of Object.entries(state.bindings?.[file] || {}))
        if (id === replace) pending.set(key, task)
  }
  return pending
}

export function sourceChange(state, sheet, { file, role, replace }) {
  if (!replace)
    return { sheets: [...state.sheets, sheet], bindings: assignSource(state, file, role, sheet.id) }
  const links = linkedRoles(state, replace)
  if (!links.some((l) => l.file === file && l.role === role))
    throw Error('Source assignment changed. Try again.')
  const issues = []
  const bindings = { ...state.bindings }
  for (const link of links) {
    const missing = link.spec?.columns.filter((c) => !sheet.columns.includes(c))
    if (!missing) issues.push(link.label + ' is unavailable')
    else if (missing.length) issues.push(link.label + ' needs ' + missing.join(', '))
    bindings[link.file] = { ...bindings[link.file], [link.role]: sheet.id }
  }
  if (issues.length) throw Error('Source unchanged. ' + issues.join(' · '))
  // Commit the new dataset and all references together. Startup reclaims the old storage.
  return {
    bindings,
    sheets: state.sheets.map((s) => (s.id === replace ? { ...sheet, closed: s.closed } : s)),
    active: state.active === replace ? sheet.id : state.active,
  }
}

// Keep unresolved target nodes so two consumers can connect before the owner is installed.
export function sharedBindings(catalog, bindings = {}) {
  const owners = new Map(),
    graph = new Map(),
    roles = new Map()
  const key = (workflow, source) => JSON.stringify([workflow, source])
  for (const [file, w] of Object.entries(catalog)) {
    if (!w.id || w.error) continue
    owners.set(w.id, [...(owners.get(w.id) || []), file])
  }
  for (const [file, w] of Object.entries(catalog)) {
    if (!w.id || w.error) continue
    for (const [role, { share }] of Object.entries(w.sources)) {
      const node = key(w.id, role)
      roles.set(node, { file, role })
      if (!share) continue
      const targets = owners.get(share.workflow) || []
      if (targets.length > 1 || owners.get(w.id).length > 1)
        throw Error('Ambiguous workflow id for shared source ' + w.id + ' / ' + role)
      if (targets.length && !Object.hasOwn(catalog[targets[0]].sources, share.source))
        throw Error('Unknown shared source ' + share.workflow + ' / ' + share.source)
      const target = key(share.workflow, share.source)
      for (const [a, b] of [
        [node, target],
        [target, node],
      ])
        graph.set(a, [...(graph.get(a) || []), b])
    }
  }
  const next = { ...bindings },
    seen = new Set()
  for (const node of graph.keys()) {
    if (seen.has(node)) continue
    const group = new Set([node]),
      links = [],
      ids = new Set()
    for (const k of group) {
      seen.add(k)
      for (const neighbor of graph.get(k)) group.add(neighbor)
      const link = roles.get(k)
      if (!link) continue
      links.push(link)
      const id = bindings[link.file]?.[link.role]
      if (id) ids.add(id)
    }
    if (ids.size > 1)
      throw Error(
        'Conflicting files for shared sources: ' + links.map((l) => l.file + ' / ' + l.role).join(', '),
      )
    if (ids.size) for (const { file, role } of links) next[file] = { ...next[file], [role]: [...ids][0] }
  }
  return next
}

export function workflowTab(state, file) {
  const w = state.catalog?.[file]
  if (!w?.sources) return
  const missing = Object.entries(w.sources).some(([role, spec]) => {
    const sheet = state.sheets.find((s) => s.source && s.id === state.bindings?.[file]?.[role])
    return !sheet || spec.columns.some((c) => !sheet.columns.includes(c))
  })
  return missing ? 'Sources' : 'Run'
}

export function fieldOptions(field, headers) {
  if (field.sourceColumns) return headers[field.sourceColumns] || []
  if (field.kind !== 'columnPicker') return field.options || []
  const [first, ...rest] = field.sources
  return (headers[first] || []).filter((c) => rest.every((r) => headers[r]?.includes(c)))
}

export function reconcileFields(fields, headers, saved = {}) {
  const values = {},
    removed = []
  for (const field of fields) {
    const { name, kind } = field
    const options = fieldOptions(field, headers).map((o) => o.value ?? o)
    const multiple = ['checkboxList', 'multi', 'columnPicker'].includes(kind)
    let value = saved.values?.[name] ?? field.default ?? (multiple ? [] : kind === 'checkbox' ? false : '')
    if (kind === 'month' && value === 'current') {
      const date = new Date()
      value = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0')
    }
    if (multiple) {
      const old = fieldOptions(field, saved.headers || {}).map((o) => o.value ?? o)
      const selected = value === 'all' ? options : Array.isArray(value) ? value : []
      if (saved.values?.[name]) removed.push(...selected.filter((c) => !options.includes(c)))
      value = options.filter(
        (c) =>
          selected.includes(c) ||
          (!old.includes(c) &&
            (field.default === 'all' || (Array.isArray(field.default) && field.default.includes(c)))),
      )
    }
    if (kind === 'select' && value !== '' && !options.includes(value)) {
      if (saved.values?.[name]) removed.push(value)
      value = ''
    }
    values[name] = value
  }
  return { values, removed }
}
