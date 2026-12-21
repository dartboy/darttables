import React from 'react'
import { useSelection } from './Selection.jsx'
import { indices } from './selection.js'

export function TableNumberActions({ sheet, total, disabled, mutate }) {
  const { selected } = useSelection()
  return (
    <NumberActions
      parts={selected.get(sheet.id)?.parts}
      first={0}
      last={total - 1}
      disabled={disabled || sheet.source}
      readOnly={sheet.source}
      apply={(operation, cols) => mutate('transform', { operation, cols })}
    />
  )
}

export function NumberActions({ parts = [], first, last, disabled, readOnly, apply }) {
  const whole =
    first <= last &&
    parts.length &&
    parts.every(({ kind, box }) => kind === 'column' && box[0] === first && box[2] === last)
  const hint = readOnly
    ? 'Make an editable copy first'
    : !whole
      ? 'Select one or more column headers first'
      : ''
  return (
    <>
      {[
        ['strip', 'Strip number formatting', 'Remove thousands separators from selected columns'],
        ['truncate', 'Drop decimals', 'Remove fractional digits without rounding'],
      ].map(([operation, label, title]) => (
        <button
          key={operation}
          disabled={disabled || !whole}
          title={hint || title}
          onClick={() => apply(operation, indices(parts, 1))}
        >
          {label}
        </button>
      ))}
    </>
  )
}
