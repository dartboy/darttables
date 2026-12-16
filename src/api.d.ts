declare module 'darttables' {
  export type RowStyle = 'good' | 'warning' | 'problem' | 'info' | 'muted'
  export type Tone = Exclude<RowStyle, 'muted'> | 'neutral'
  export type Value = string | number | null
  export type ColumnRole = { left: string; right: string; role: 'Key' | 'Compare' | 'Context' | 'Hide' }
  export type RecordGroups = { keys: number; context: number[]; categories: string[]; breakdown: string }
  export interface OutputHandle {
    readonly rows: number
    group(category: string, changed: number[], records: unknown[][]): Promise<void>
    row(
      values: unknown[],
      options?: {
        style?: RowStyle
        cells?: Record<number, RowStyle>
        flags?: string[]
        notes?: Record<string, string>
      },
    ): Promise<void>
  }
  export type SourceSpec = Workflow<any, any>['sources'][string]
  export type OutputTableSpec = Workflow<any, any>['outputs']['tables'][string]
  export interface TableHandle {
    columns: string[]
    table: string
    rowCount: number
    field(column: string, alias?: string): string
    rows(): AsyncGenerator<string[]>
  }
  export interface SourceHandle {
    columns: string[]
    table: string
    rowCount: number
    field(column: string, alias?: string): string
    key(name: string, alias?: string): string
    norm(...parts: unknown[]): string
    normAs(transform: string, ...parts: unknown[]): string
  }
  export interface RunContext<P = Record<string, any>, C = any> {
    params: P
    setup: Record<string, any>
    tables: Record<string, TableHandle>
    config: C
    src: Record<string, SourceHandle>
    db: {
      exec(sql: string): void
      run(sql: string, ...args: Value[]): { changes: number }
      get(sql: string, ...args: Value[]): Record<string, any> | undefined
      prep(sql: string): { run(...args: Value[]): { changes: number } }
      tx<T>(fn: () => T): T
      function(name: string, fn: (...args: any[]) => Value): void
    }
    rows<T = Record<string, any>>(sql: string, ...args: Value[]): AsyncGenerator<T>
    output(
      name: string,
      options?: { columns?: string[]; group?: string; groups?: RecordGroups },
    ): OutputHandle
    reconcile(label: string, total: number, parts: Record<string, number>): void
    kpi(name: string, value: number, tone?: Tone): void
    issue(category: string, item: string, details?: string, level?: 'info' | 'warning'): void
    log(text: string): void
    step(zeroBasedIndex: number): void
    progress(fraction: number): void
  }
  type Option = string | { value: string | number; label: string }
  type Input<C> = {
    name: string
    label: string
    keyLabel?: string
    kind:
      | 'tableInput'
      | 'columnPicker'
      | 'checkboxList'
      | 'textarea'
      | 'columnRoles'
      | 'text'
      | 'paste'
      | 'select'
      | 'multi'
      | 'checkbox'
      | 'number'
      | 'month'
    default?: string | string[] | number | number[] | boolean | (() => number)
    options?: Option[] | ((config: C) => Option[])
    sources?: string[]
    maxWidth?: number
    headers?: boolean
    sourceColumns?: string
    when?: { field: string; equals: unknown }
    min?: number
    max?: number
    help?: string
    accept?: RegExp
    split?: 'default' | 'newline'
    required?: boolean
    noun?: string
    dedupe?: boolean
    ignoreInvalid?: boolean
  }
  type FieldHelper = (
    name: string,
    label: string,
    options?: Omit<Input<any>, 'name' | 'label' | 'kind'>,
  ) => Input<any>
  export const text: FieldHelper,
    textarea: FieldHelper,
    number: FieldHelper,
    month: FieldHelper,
    checkbox: FieldHelper,
    select: FieldHelper,
    checkboxList: FieldHelper,
    columnPicker: FieldHelper,
    pasteList: FieldHelper,
    tableInput: FieldHelper
  export interface Workflow<P, C> {
    id: string
    name: string
    api?: 0 | 1 | 2
    description?: string
    tests: Array<() => void | Promise<void>>
    sources: Record<
      string,
      {
        label?: string
        columns: string[]
        share?: { workflow: string; source: string }
        keys?: Record<string, string[] | { columns: string[]; as: string }>
      }
    >
    setup?: Input<C>[] | { roles: [string, string]; action?: string; submit?: string }
    paired?: { roles: [string, string]; action?: string; submit?: string }
    indexes?: Record<string, string>
    transforms?: Record<string, (...args: any[]) => string>
    config?: { defaults: C; validate?: (config: C) => void }
    inputs?: Input<C>[]
    validate?: (values: Record<string, any>, config: C) => P
    outputs: {
      tables: Record<
        string,
        {
          columns?: string[]
          flags?: { column: string; tones?: Record<string, Tone>; prefixTones?: Record<string, Tone> }
        }
      >
      layout?: 'tabs' | 'stacked'
      switcher?: { label: string }
    }
    steps?: string[]
    kpis?: string[]
    summary?: (params: P, config: C) => string
    stuckAfterSeconds?: number
    run(ctx: RunContext<P, C>): Promise<void>
  }
  export function defineWorkflow<P = Record<string, any>, C = any>(workflow: Workflow<P, C>): Workflow<P, C>
}
