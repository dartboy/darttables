// Work on digits directly so grouped identifiers retain leading zeros and precision.
export const decimalNumber = /^([+-]?)(\d{1,3}(?:,\d{3})+|\d+|(?=\.))(\.\d+)?$/

export function transformNumber(value, operation) {
  if (typeof value !== 'string') return value
  const match = decimalNumber.exec(value.trim())
  if (!match) return value
  const [, sign, integer, fraction] = match
  if (operation === 'strip' && integer.includes(','))
    return sign + integer.replaceAll(',', '') + (fraction || '')
  if (operation === 'truncate' && fraction)
    return !integer || (sign === '-' && /^0+$/.test(integer)) ? '0' : sign + integer
  return value
}
