// Loaded as the standalone "darttables" module inside the workflow worker.
export const defineWorkflow = (definition) => definition
const field =
  (kind) =>
  (name, label, options = {}) => ({ ...options, kind, name, label })
export const text = field('text')
export const textarea = field('textarea')
export const number = field('number')
export const month = field('month')
export const checkbox = field('checkbox')
export const select = field('select')
export const checkboxList = field('checkboxList')
export const columnPicker = field('columnPicker')
export const pasteList = field('paste')
export const tableInput = field('tableInput')
