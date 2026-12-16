const supported = new Set([
  'textarea',
  'checkboxList',
  'columnPicker',
  'tableInput',
  'columnRoles',
  'text',
  'paste',
  'select',
  'multi',
  'checkbox',
  'number',
  'month',
])
export function describe(def, config) {
  const paired = def.api === 2 ? def.paired : def.setup
  if (def.api === 2 && def.setup !== undefined && !Array.isArray(def.setup))
    throw Error('Use an array for setup')
  const setup = def.api === 2 ? def.setup || [] : []
  if (paired) {
    const roles = paired.roles
    if (
      roles?.length !== 2 ||
      new Set(roles).size !== 2 ||
      roles.some((r) => !Object.hasOwn(def.sources, r)) ||
      Object.keys(def.sources).length !== 2
    )
      throw Error('Choose two source roles')
  }
  const roleInputs = (def.inputs || []).filter((f) => f.kind === 'columnRoles')
  if (roleInputs.length > 1) throw Error('Use one shared column picker per workflow')
  for (const [role, name] of Object.entries(def.indexes || {}))
    if (!paired?.roles.includes(role) || !roleInputs.some((i) => i.name === name))
      throw Error('Check the source and column picker for ' + role)
  const names = new Set()
  for (const [role, s] of Object.entries(def.sources)) {
    if (!Array.isArray(s.columns) || s.columns.some((c) => typeof c !== 'string'))
      throw Error('WF-104 Supply column names for ' + role)
    if (s.share && ![s.share.workflow, s.share.source].every((x) => typeof x === 'string' && x.trim()))
      throw Error('Check shared source for ' + role)
    for (const [key, spec] of Object.entries(s.keys || {})) {
      const columns = Array.isArray(spec) ? spec : spec.columns
      if (!columns?.length || columns.some((c) => !s.columns.includes(c)))
        throw Error('WF-202 Check columns in key ' + key)
      if (spec.as && spec.as !== 'number' && typeof def.transforms?.[spec.as] !== 'function')
        throw Error('WF-202 Declare transform ' + spec.as)
    }
  }
  return [...setup, ...(def.inputs || [])].map(({ options, default: value, ...input }) => {
    if (!input.name || names.has(input.name) || !supported.has(input.kind))
      throw Error('WF-104 Supply a unique input name and a supported kind')
    if (input.kind === 'columnRoles' && !paired) throw Error('Column roles require paired setup')
    if (input.maxWidth != null && (!Number.isFinite(input.maxWidth) || input.maxWidth <= 0))
      throw Error('Invalid maxWidth for ' + input.name)
    if (setup.some((f) => f.name === input.name) && ['columnRoles', 'tableInput'].includes(input.kind))
      throw Error('Use ' + input.kind + ' in inputs')
    if (input.kind === 'columnPicker') {
      input.sources ??= Object.keys(def.sources)
      if (
        !Array.isArray(input.sources) ||
        !input.sources.length ||
        input.sources.some((role) => !Object.hasOwn(def.sources, role))
      )
        throw Error('Check column sources for ' + input.name)
    }
    if (input.sourceColumns && !Object.hasOwn(def.sources, input.sourceColumns))
      throw Error('Unknown source for ' + input.name)
    if (
      input.when &&
      ![...setup, ...(def.inputs || [])].some((f) => f.name === input.when.field && f.name !== input.name)
    )
      throw Error('Unknown condition for ' + input.name)
    names.add(input.name)
    const choices = typeof options === 'function' ? options(config) : options
    if (
      ['select', 'multi', 'checkboxList'].includes(input.kind) &&
      !input.sourceColumns &&
      !Array.isArray(choices)
    )
      throw Error('WF-104 Supply options for ' + input.name)
    return { ...input, options: choices, default: typeof value === 'function' ? value() : value }
  })
}
export function parseInputs(fields, raw, previews, conditions = raw) {
  const values = {}
  for (const f of fields) {
    const value = raw[f.name]
    values[f.name] = value
    if (f.when && conditions[f.when.field] !== f.when.equals) continue
    if (f.kind === 'paste') {
      const { items, invalid } = previews?.get(f) ?? pasteValues(f, value)
      if (invalid.length && !f.ignoreInvalid) throw Error('Check values in ' + f.label)
      values[f.name] = items
    }
    if ((f.required ?? f.kind === 'paste') && (values[f.name] == null || values[f.name].length === 0))
      throw Error(f.label + ' is required')
    if (f.required && f.kind === 'checkbox' && !value) throw Error(f.label + ' is required')
    if (f.kind === 'number' && value !== '' && (!Number.isFinite(value) || value < f.min || value > f.max))
      throw Error('Check number in ' + f.label)
  }
  return values
}

export function pasteValues(field, raw) {
  const items = [],
    invalid = [],
    seen = new Set()
  const pattern = field.accept && new RegExp(field.accept)
  for (const item of String(raw ?? '')
    .split(field.split === 'newline' ? /\r?\n/ : /[\s,;]+/)
    .map((v) => v.trim())
    .filter(Boolean)) {
    if (pattern) {
      pattern.lastIndex = 0
      if (!pattern.test(item)) {
        invalid.push(item)
        continue
      }
    }
    const key = item.replaceAll('-', '_')
    if (field.dedupe && seen.has(key)) continue
    seen.add(key)
    items.push(item)
  }
  return { items, invalid, unique: seen.size }
}
