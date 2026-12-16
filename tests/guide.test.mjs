import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, parseInputs } from '../src/validate.js'
import { sharedBindings, workflowTab, reconcileFields } from '../src/workflowState.js'
import { scratchData } from '../src/scratch.js'

test('downloadable examples and field helpers stay in sync with the API', async () => {
  const guide = await readFile('public/workflow_guide.md', 'utf8')
  assert.ok(guide.includes(await readFile('tools/example.ts', 'utf8')))
  const types = await readFile('src/api.d.ts', 'utf8')
  const api = await import('../src/workflowApi.js')
  for (const helper of [
    'text',
    'textarea',
    'number',
    'month',
    'checkbox',
    'select',
    'checkboxList',
    'columnPicker',
    'pasteList',
    'tableInput',
  ]) {
    assert.ok(guide.includes('`' + helper + '`'))
    assert.ok(types.includes(helper + ':'))
    const field = api[helper]('id', 'Label', { maxWidth: 400 })
    assert.deepEqual(field, {
      name: 'id',
      label: 'Label',
      maxWidth: 400,
      kind: helper === 'pasteList' ? 'paste' : helper,
    })
  }
  assert.equal([...guide.matchAll(/```ts\n([\s\S]*?)```/g)].length, 4)
  assert.match(guide, /Ask the user to clarify/)
})

test('a chain resolves from either end including missing owners, never by spelling', () => {
  const link = (workflow) => ({ columns: [], share: { workflow, source: 'x' } })
  const a = { id: 'a', sources: { x: { columns: ['ID'] } } },
    b = { id: 'b', sources: { x: link('a') } },
    c = { id: 'c', sources: { x: link('b') } }
  const expected = { a: { x: 'data' }, b: { x: 'data' }, c: { x: 'data' } }
  for (const catalog of [
    { a, b, c },
    { c, b, a },
  ])
    for (const file of ['a', 'b', 'c'])
      assert.deepEqual(sharedBindings(catalog, { [file]: { x: 'data' } }), expected)
  assert.deepEqual(sharedBindings({ c }, { c: { x: 'data' } }), { c: { x: 'data' } })
  assert.throws(() => sharedBindings({ a, b, c }, { a: { x: '1' }, c: { x: '2' } }), /Conflicting/)
  assert.throws(() => sharedBindings({ a, b, other: a }), /Ambiguous/)
  assert.throws(() => sharedBindings({ a: { ...a, sources: {} }, b }), /Unknown shared/)
  const state = { catalog: { a, b }, sheets: [{ source: true, id: 'data', columns: [] }], bindings: expected }
  assert.equal(workflowTab(state, 'a'), 'Sources')
  assert.equal(workflowTab(state, 'b'), 'Run')
})

test('setup retains intentional exclusions, adds new defaults and reports lost fields', () => {
  const spec = {
    api: 2,
    sources: { a: { columns: [] }, b: { columns: [] } },
    setup: [{ name: 'cols', kind: 'columnPicker', label: 'Choose', default: 'all', required: true }],
  }
  const fields = describe(spec, {})
  const headers = { a: ['X', 'Y', 'Z'], b: ['Y', 'Z', 'X'] }
  const saved = { headers, values: { cols: ['Y', 'Z'] } }
  assert.deepEqual(reconcileFields(fields, { a: ['X', 'Z', 'New'], b: ['New', 'Z', 'X'] }, saved), {
    values: { cols: ['Z', 'New'] },
    removed: ['Y'],
  })
  assert.throws(() => parseInputs(fields, { cols: [] }), /required/)
  assert.throws(() => describe({ ...spec, inputs: spec.setup }, {}), /unique/)
  for (const field of [
    { kind: 'select' },
    { kind: 'checkboxList' },
    { kind: 'columnPicker', sources: ['missing'] },
    { kind: 'text', maxWidth: -1 },
    { kind: 'bogus' },
  ])
    assert.throws(() => describe({ ...spec, inputs: [{ name: 'x', ...field }] }, {}))
  const controls = describe(
    {
      ...spec,
      setup: [],
      inputs: [
        { kind: 'checkbox', name: 'show' },
        { kind: 'number', name: 'amount', label: 'Amount', min: 1, when: { field: 'show', equals: true } },
      ],
    },
    {},
  )
  assert.doesNotThrow(() => parseInputs(controls, { show: false, amount: 0 }))
  assert.throws(() => parseInputs(controls, { show: true, amount: 0 }), /Amount/)
})

test('pasted table header can be undone without losing edited values', () => {
  const { meta, rows } = scratchData({
    op: 'paste',
    workflowInput: true,
    headers: true,
    text: 'Code\tNote\n001\t"two\nlines"\n002\t',
  })
  assert.deepEqual(rows, [
    ['001', 'two\nlines'],
    ['002', ''],
  ])
  rows[0][1] = 'edited'
  const all = scratchData({ op: 'header', inputs: [meta] }, () => rows)
  assert.deepEqual(all.meta.columns, ['A', 'B'])
  assert.deepEqual(all.rows[0], ['Code', 'Note'])
  const restored = scratchData({ op: 'header', inputs: [all.meta] }, () => all.rows)
  assert.deepEqual(restored.rows, [
    ['001', 'edited'],
    ['002', ''],
  ])
})
