export type CellRange = [number, number, number, number]
export type FormulaResult = { value: string | number | boolean; stale?: boolean; error?: string }
export type CellStyle = { css: Record<string, string | number>; format?: string | number }
export type Cell = FormulaResult & { formula?: string; style?: number | string; start?: number; end?: number }
export type Worksheet = {
  name: string
  hidden: boolean
  path: string
  cells: Map<number, Cell>
  layout: { end: number[]; freeze: number[]; merges: CellRange[]; h: number[][]; w: number[][] }
}
export type WorkbookEdit =
  | { i: number; r: number; c: number; input: string }
  | { i: number; c: number; width: number }
export interface Workbook {
  format: 'ods' | 'xlsx'
  first: number
  sheets: Worksheet[]
  ensure(i: number, to?: number): Worksheet
  viewport(
    i: number,
    rows: number[],
    cols: number[],
  ): { cells: unknown[]; layout: Worksheet['layout']; done: boolean }
}
export function openBook(bytes: Uint8Array, format: Workbook['format']): Workbook
