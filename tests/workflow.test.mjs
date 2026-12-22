import test from 'node:test'
import assert from 'node:assert/strict'
import { pinState, sourceChange, runFile, workflowSourceTasks } from '../src/workflowState.js'
import { parseInputs, pasteValues } from '../src/validate.js'

test('pin first five successful installations, never refill or reset manual choices', () => {
  const catalog = { broken: { error: 'dependency' }, a: {}, b: {}, c: {}, d: {}, e: {}, f: {} }
  const state = pinState({ catalog })
  assert.deepEqual(state.pins, ['a', 'b', 'c', 'd', 'e'])
  state.pins = ['e', 'd', 'b', 'a', 'f']
  assert.deepEqual(pinState(state, { ...catalog, g: {}, broken: {} }).pins, state.pins)
  assert.deepEqual(pinState(pinState({ catalog: { a: {} } }), { a: {}, b: {} }).pins, ['a', 'b'])
})

test('shared updates check all roles, leave independent datasets and past runs intact', () => {
  const state = {
    catalog: {
      a: { sources: { x: { columns: ['id'] } } },
      b: { sources: { y: { columns: ['name'] }, z: { columns: [] } } },
    },
    sheets: [
      { id: 'old', name: 'a.csv' },
      { id: 'other', name: 'a.csv' },
    ],
    active: 'old',
    bindings: { a: { x: 'old' }, b: { y: 'old', z: 'other' } },
    runs: [{ sources: [{ id: 'old' }] }],
  }
  const assignment = { file: 'a', role: 'x', replace: 'old' }
  const next = { id: 'new', name: 'a.csv', columns: ['id', 'name'] }
  assert.throws(() => sourceChange(state, { ...next, columns: ['id'] }, assignment), /b \/ y needs name/)
  const change = sourceChange(state, next, assignment)
  assert.deepEqual(change.bindings, { a: { x: 'new' }, b: { y: 'new', z: 'other' } })
  assert.equal(change.active, 'new')
  assert.equal(state.runs[0].sources[0].id, 'old')
  assert.equal(state.bindings.a.x, 'old')
  assert.equal(sourceChange(state, next, { ...assignment, replace: null }).bindings.b.y, 'old')
})
test('legacy runs use the entry file before imported modules', () => {
  assert.equal(runFile({ versions: { 'workflow.ts': 'a', 'helper.ts': 'b' } }), 'workflow.ts')
  assert.equal(runFile({ file: 'new.ts', versions: { 'helper.ts': 'a' } }), 'new.ts')
})
test('paste options are independent and keep first spelling', () => {
  const f = { kind: 'paste', name: 'x', label: 'Codes', accept: /^A[-_]1$/g }
  assert.deepEqual(parseInputs([f], { x: 'A-1,A_1' }).x, ['A-1', 'A_1'])
  assert.throws(() => parseInputs([f], { x: 'A-1 bad' }), /Check values/)
  const field = { ...f, dedupe: true, ignoreInvalid: true }
  assert.deepEqual(pasteValues(field, 'A-1 A_1 bad'), { items: ['A-1'], invalid: ['bad'], unique: 1 })
  assert.deepEqual(parseInputs([field], { x: 'A_1 A-1 bad' }).x, ['A_1'])
  assert.throws(() => parseInputs([field], { x: 'bad' }), /required/)
})

test('pending source imports reserve shared roles and all links to a replacement', () => {
  const state = {
    catalog: {
      owner: { id: 'owner', sources: { first: {} } },
      other: {
        id: 'other',
        sources: { shared: { share: { workflow: 'owner', source: 'first' } }, independent: {}, linked: {} },
      },
    },
    bindings: { other: { linked: 'old', independent: 'different' } },
  }
  const task = { id: 'pending', assignment: { file: 'owner', role: 'first' } }
  const replacement = { id: 'new', assignment: { file: 'third', role: 'x', replace: 'old' } }
  const pending = workflowSourceTasks(state, 'other', [task, replacement, { id: 'workbook' }])
  assert.deepEqual(
    [...pending],
    [
      ['shared', task],
      ['linked', replacement],
    ],
  )
})
