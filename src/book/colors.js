import { parse } from './core.js'
const standard = (
  '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF '.repeat(2) +
  '800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'
).split(' ')
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const hex = (channels) => '#' + channels.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
export function palette(zip, xml) {
  const indexed = [],
    theme = ['FFFFFF', '000000']
  const names = [
    'lt1',
    'dk1',
    'lt2',
    'dk2',
    'accent1',
    'accent2',
    'accent3',
    'accent4',
    'accent5',
    'accent6',
    'hlink',
    'folHlink',
  ]
  let slot = -1,
    scheme = false
  const part = zip.xml('xl/theme/theme1.xml', true)
  if (part)
    parse(
      part,
      (n, a) => {
        if (n === 'clrScheme') scheme = true
        if (!scheme) return
        if (names.includes(n)) slot = names.indexOf(n)
        if (slot >= 0 && ['srgbClr', 'sysClr'].includes(n)) theme[slot] = a.lastClr || a.val
      },
      (n) => {
        if (n === 'clrScheme') scheme = false
        if (names.includes(n)) slot = -1
      },
    )
  if (xml.includes('indexedColors'))
    parse(xml, (n, a) => {
      if (n === 'rgbColor') indexed.push(a.rgb)
    })
  return (a) => {
    const code = a.rgb ?? theme[a.theme] ?? indexed[a.indexed] ?? standard[a.indexed]
    if (!/^(?:[a-f\d]{2})?[a-f\d]{6}$/i.test(code)) return
    const base = '#' + code.slice(-6)
    const tint = Math.max(-1, Math.min(1, +a.tint))
    if (!tint) return base
    const channels = rgb(base),
      l = (Math.max(...channels) + Math.min(...channels)) / 2
    const target = tint < 0 ? l * (1 + tint) : l + (255 - l) * tint
    const ratio = Math.min(target, 255 - target) / (Math.min(l, 255 - l) || 1)
    return hex(channels.map((v) => target + (v - l) * ratio))
  }
}
const valid = (v) => /^#[a-f\d]{6}$/i.test(v)
function lightness(color) {
  const [r, g, b] = rgb(color).map((v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function darkStyle(css) {
  if (!css) return
  const result = { ...css }
  const bg = css.backgroundColor
  if (valid(bg)) {
    const channels = rgb(bg)
    const spread = Math.max(...channels) - Math.min(...channels)
    result.backgroundColor = hex(
      channels.map((v, i) =>
        spread > 24 ? 18 + v * 0.39 : [42, 43, 46][i] + Math.min(66, (255 - v) * 0.46),
      ),
    )
  }
  const back = valid(result.backgroundColor) ? result.backgroundColor : '#2a2826'
  if (valid(css.color) || valid(bg)) {
    const fg = valid(css.color) && css.color !== '#000000' ? css.color : '#eeeeee'
    const l = lightness(back)
    for (let n = 0; n <= 10; n++) {
      const candidate = hex(rgb(fg).map((v) => v + ((255 - v) * n) / 10))
      if ((lightness(candidate) + 0.05) / (l + 0.05) >= 4.5 || n === 10) {
        result.color = candidate
        break
      }
    }
  }
  for (const k of Object.keys(css))
    if (k.startsWith('border')) result[k] = css[k].replace(/#[a-f\d]{6}/i, '#64666b')
  return result
}
