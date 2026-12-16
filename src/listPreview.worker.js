import { listRows, previewComparison } from './scratch.js'

let other
onmessage = ({ data: { tables, index, text, original } }) => {
  try {
    if (original !== undefined) other = listRows(original)
    postMessage(previewComparison(tables, index, text, other))
  } catch (error) {
    postMessage({ error: error.message })
  }
}
