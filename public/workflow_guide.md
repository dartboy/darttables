# DartTables workflow guide for AI authors · API 2

## Before you write code

Summarize what the user wants to accomplish, what each output row represents and which data comes from files, pasted tables or form fields. **Ask the user to clarify consequential edge cases before generating the file.** Group related questions, offer a recommended default with its effect, and wait for answers. Skip settled and irrelevant questions. Confirm important decisions and assumptions. If the user delegates a choice, state the rule you chose. Ask for synthetic headers and a few invented records instead of private data.

| Check | Questions to consider |
| --- | --- |
| Duplicates | Keep, pair in order, flag, or collapse by key? Which occurrence wins? |
| Matching | Are case, spaces and leading zeros significant? Do two blanks match? |
| Joins | For multiple matches return the first, each pair or a total? Keep unmatched rows from which side? |
| Numbers | What happens to invalid values, blanks and zero? Units and rounding? |
| Dates | Input format, timezone and inclusive boundaries? |
| Columns | Fixed headers or user choices? What if headers differ? |
| Setup | Which choices should be remembered between runs? Which vary each time? |
| Sharing | Reuse a specific workflow ID and source role? |
| Results | Required tables, columns, order, flags and totals? |
| Scale | How many rows, how often, and which repeated lookups need indexes? |

Use concrete cases. For example, “If the first CSV has two rows with the same key and the second has one, should we pair one and flag the extra, flag both results, or keep just one row per key?”

### Deliverable

Return a complete downloadable UTF-8 `.ts` file with a stable unique ID, `api: 2`, at least one meaningful test and an async run function. Use the structure below. Include every helper. No placeholders, build step or external packages. Give installation steps, role assignments, defaults and a small synthetic acceptance test with expected results. Say what you verified and what you predicted.

Only install trusted code. Workflows execute locally in a browser worker. Top-level code and tests run during inspection and can affect workspace data. Keep initialization deterministic. Avoid DOM, HTML, network, storage, timers, dynamic imports, telemetry and credentials. Treat cells as data. Use only static imports from `darttables` and, if explicitly needed, sibling `./name.ts` workflow files installed together. TypeScript syntax is stripped without type checking.

Choose **Custom Workflows → Install files**. Pin or unpin from the workflow page. Connect any missing files in **Sources**, then open **Run**. History stores completed outputs. Open as sheet creates an editable copy.

## Minimal workflow with an indexed lookup

Save as `example.ts`. Give Stations a CSV with header `station,reading` and rows `Hill,19` and `Lake,21`. Run with Hill to get HILL and 19, Found 1. Repeated Hill records produce repeated results in file order. Lowercase hill gives zero hits because uppercase conversion happens after matching.

```ts
// Only install code you trust. It runs locally and may affect other workspace data.
import { defineWorkflow, text } from 'darttables'
export function clean(value: string) {
  return value.trim().toUpperCase()
}
export default defineWorkflow({
  api: 2,
  id: 'reading',
  name: 'Find readings',
  tests: [
    () => {
      if (clean(' abc ') !== 'ABC') throw Error('Unexpected capitalization')
    },
  ],
  sources: {
    stations: { label: 'Stations', columns: ['station', 'reading'], keys: { station: ['station'] } },
  },
  inputs: [text('name', 'Station', { default: 'Hill' })],
  outputs: { tables: { Readings: { columns: ['Station', 'Value'] } } },
  async run(ctx) {
    const s = ctx.src.stations
    const out = ctx.output('Readings')
    for await (const row of ctx.rows(
      `SELECT ${s.field('reading')} AS value FROM ${s.table} WHERE ${s.key('station')}=? ORDER BY rid`,
      s.norm(ctx.params.name),
    )) {
      await out.row([clean(ctx.params.name), row.value])
    }
    ctx.kpi('Found', out.rows)
  },
})
```

## Inputs and optional setup

Import each helper by name from `darttables`. Each returns a field declaration. Call `helper('name', 'Label', options)`. Put declarations in `inputs: [...]` and access values as `ctx.params.name`. Use unique field names across inputs and setup. Shared options include `default`, `help`, `required`, `maxWidth` in pixels and `when: { field: 'advanced', equals: true }`. A condition uses strict equality. Hidden fields skip validation, so guard their use in your code too.

| Helper | Value and use |
| --- | --- |
| `text`, `textarea` | String, initially empty. Use for codes or freeform notes. |
| `number` | Number or empty string. Set `min`, `max` and a numeric default. Preserve zero. |
| `month` | YYYY-MM string. Use `default: 'current'` for the local month. |
| `checkbox` | Boolean, initially false. Use for a switch like “Ignore spaces”. Required means checked. |
| `select` | One value. Use `options: ['All','Open']` or `[{value: 1, label: 'First'}]`. |
| `checkboxList` | Array of checked option values. Use the same options, plus an optional default array or `'all'`. |
| `columnPicker` | Array of checked headers in source order. Scrollable with Select all and Clear. `sources: ['a','b']` offers exact common headers. Omit for all sources. |
| `pasteList` | String array. Use for a list of codes. See below. |
| `tableInput` | Editable spreadsheet range in `ctx.tables`. Use in regular inputs only. |

For `select` and `checkboxList`, use `sourceColumns: 'orders'` instead of options for a file's actual headers. Static options may also be a function of config. For business validation, throw a helpful Error before producing results. Optional `validate(values, config)` returns the entire replacement params object. For advanced JSON settings use `config: { defaults: {...}, validate(config) {...} }` and read `ctx.config`. Users can edit this under Sources.

**Use setup only for requested one-time choices.** Put fields in an optional `setup: [...]` array. Read them through `ctx.setup`. For instance, remember which fields identify a customer while keeping the reporting month in inputs. Setup appears above inputs until the first successful run. Configure setup opens the same pane below Sources. Header additions, removals, reordering, renames and setup definition changes trigger review. Replacing rows under identical headers keeps completed setup. A failed first run leaves it open.

## Sources and sharing

Every role in `sources` requires a file. Use `sources: {}` for input-only workflows. Each role has `columns` listing exact required header names. Use `columns: []` for dynamic headers and inspect `ctx.src.role.columns`. CSV/TSV imports trim headers, name blanks like Column 2 and suffix collisions like Code (2). Extra columns are allowed. Check the actual imported labels. For XLSX/ODS select a sheet, range and header. Displayed text preserves formatted identifiers. Snapshots do not refresh automatically.

Declare sharing on the consuming role with `share: { workflow: 'reading', source: 'stations' }` using the other definition's stable ID and role key. Either workflow can add the file first. Replace updates linked roles together after validation. Identical filenames never establish sharing. Keep IDs unique and distinguish shared data from sibling code imports.

### Shared source, indexed join and warning flags

Save as `reconcile.ts` alongside `example.ts`. Here the sibling import reuses a function, so both files are required. For a standalone file inline `clean` and remove its import. Readings links to Stations. Give Limits a CSV with `station,limit` and `Hill,18`. Expect one HILL warning with reading 19. Hover or focus Exceeded to see Limit 18. Equal or invalid values, blank keys and missing matches are excluded. Repeated keys yield every exceeding pair.

```ts
import { defineWorkflow, checkbox } from 'darttables'
import { clean } from './example.ts'

function exceeded(value: string, limit: string) {
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/
  return [value, limit].every(x => decimal.test(x.trim()) && Number.isFinite(Number(x)))
    && Number(value) > Number(limit)
}

export default defineWorkflow({
  api: 2, id: 'reconcile', name: 'Over limit',
  tests: [() => {
    if (!exceeded('19','18') || !exceeded('0','-1') || exceeded('','-1')
        || exceeded('18','18') || exceeded('oops','1') || exceeded('2','10'))
      throw Error('Check strict decimal comparison')
  }],
  sources: {
    readings: { label: 'Readings', share: { workflow: 'reading', source: 'stations' }, columns: ['station','reading'], keys: { id: ['station'] } },
    rules: { label: 'Limits', columns: ['station','limit'], keys: { id: ['station'] } },
  },
  inputs: [checkbox('notes','Include details',{default:true})],
  outputs: { tables: {
    Warnings: {
      columns: ['Station','Reading','Status'],
      flags: { column: 'Status', tones: { Exceeded: 'warning' } },
    },
  } },
  async run(ctx) {
    const { readings: a, rules: b } = ctx.src
    const out = ctx.output('Warnings')
    const sql = `SELECT ${a.field('station','a')} AS station, ${a.field('reading','a')} AS reading,
      ${b.field('limit','b')} AS ceiling FROM ${a.table} a JOIN ${b.table} b
      ON ${a.key('id','a')} = ${b.key('id','b')}
      WHERE ${a.key('id','a')} <> '' ORDER BY a.rid, b.rid`
    for await (const r of ctx.rows(sql)) {
      if (!exceeded(r.reading, r.ceiling)) continue
      await out.row([clean(r.station), r.reading], {
        style: 'warning', flags: ['Exceeded'],
        notes: ctx.params.notes ? { Exceeded: 'Limit ' + r.ceiling } : undefined,
      })
    }
    ctx.kpi('Warnings', out.rows, out.rows ? 'warning' : 'good')
  },
})
```

## Pasted data

`pasteList` splits on spaces, commas, semicolons and line breaks, trims and drops empty items. Use `split: 'newline'` for phrases. A list is required by default. `accept` takes a RegExp. Invalid items block Run unless `ignoreInvalid: true`. Optional `dedupe: true` keeps the first spelling, treating hyphen and underscore as equal and preserving case. `noun` labels the live count.

Save as `codes.ts`. Paste `A-1 A_1 B-2 invalid`. Expect two unique valid codes, A-1 in Matches, B-2 in Missing and one ignored item.

```ts
import { defineWorkflow, pasteList } from 'darttables'
const key = (code: string) => code.replaceAll('-', '_')
export default defineWorkflow({
  api: 2, id: 'codes', name: 'Check codes',
  description: 'Check pasted codes against a sample list.',
  tests: [() => { if (key('A-1') !== 'A_1') throw Error('Code mismatch') }],
  sources: {},
  inputs: [pasteList('codes','Product codes',{noun:'codes',
    dedupe: true, ignoreInvalid: true, accept: /^[A-Z][-_][0-9]+$/,
    help: 'Enter codes such as A-1 or B_2.'
  })],
  summary: p => p.codes.length + ' unique codes',
  outputs: { tables: { Matches: { columns: ['Code'] }, Missing: { columns: ['Code'] } } },
  async run(ctx) {
    const matches = ctx.output('Matches')
    const missing = ctx.output('Missing')
    for (const code of ctx.params.codes) {
      const table = key(code) === 'A_1' ? matches : missing
      await table.row([code])
    }
    ctx.kpi('Codes', ctx.params.codes.length)
    ctx.kpi('Found', matches.rows, 'good')
    ctx.kpi('Not found', missing.rows, missing.rows ? 'warning' : 'neutral')
  }
})
```

### Editable tables

For a wide spreadsheet beside another field, use this fragment.

```typescript
inputs: [
  tableInput('orders', 'Paste orders', {headers: true, maxWidth: 650, required: true}),
  text('region', 'Region', {maxWidth: 220})
]
```

Paste spreadsheet cells as tab-separated text. The first row supplies headers by default. Users can reverse this with the header toggle. Without headers columns are A, B, … . Tables support edits and persist locally across visits until Replace table. Sorting and filtering change the view only. A run reads all edited rows in original order. Optional tables may be absent.

```typescript
const t = ctx.tables.orders
const i = t.columns.indexOf('Order ID')
if (i < 0) throw Error('Use the first row as headers and include Order ID')
const out = ctx.output('Orders')
for await (const cells of t.rows()) await out.row([cells[i]])
```

A pasted table has `columns`, `rowCount`, `table`, `field(header, alias?)` and `rows()` yielding string arrays. Use its SQL handle like a file for joins. Pasted tables are independent of source roles. The paste limit is 1,900 columns and five million cells.

## Processing and performance

- File handle `s = ctx.src.orders` exposes `columns`, `rowCount`, `table`, `field(header, alias?)`, `key(name, alias?)`, `norm(...parts)` and `normAs(transform, ...parts)`. A file's rows are read through SQL. `rid` is the source record ID. Use explicit `ORDER BY rid` for file order.
- `for await (const r of ctx.rows(sql, ...args))` streams SQLite result objects. Alias each selected column to a distinct simple name. Interpolate only trusted SQL fragments and identifiers returned by handles. Bind user values with `?`. For repeated roles on the same file use distinct aliases. Do not write to attached tables.
- Declare indexes as `keys: { pair: ['Code','Date'] }`. Include all indexed headers in required columns. Compare `s.key('pair')` to a bound `s.norm(code,date)`. Default normalization trims, maps hyphens to underscores, preserves case and joins parts with a vertical bar. If those rules can merge distinct values use exact field comparisons instead.
- `keys: { id: {columns:['ID'], as:'number'} }` strips trailing decimal zeroes from positive integer strings. For a named function in `transforms` use its name as `as` and `s.normAs(name,...parts)`. Custom results also undergo default normalization. Index building on first use costs time. Do not assume every key is unique.
- `ctx.db.get(sql,...args)` returns one object or undefined. `db.exec(sql)` runs static SQL. `db.run(sql,...args)` and `db.prep(sql).run(...args)` return a changes count. Use synchronous `db.tx(() => {...})` for batches. Register a deterministic scalar via `db.function(name, fn)`. Bind strings, numbers or null. For long lists insert into an indexed temporary table and join. Avoid buffering entire files, unbounded joins and one query per row.
- Cells read as text. Keep IDs as strings, check blanks before numeric conversion and validate dates explicitly. Define units, rounding and timezone rules. Use `ctx.issue(category,item,details?,level?)` for diagnostics (info or warning), `ctx.log(text)` for concise messages and `ctx.reconcile(label,total,parts)` for count checks. Declare `steps: ['Reading','Writing']`, call `ctx.step(0)` then `ctx.progress(fraction)` from 0 to 1 periodically.

## Results

Declare `outputs: {tables: {Summary: {columns: ['Name','Total']}, Detail: {}}}`. Call `ctx.output('Summary')` and `ctx.output('Detail', {columns: selected})` in display order before iterating so empty tables remain available. Use nonempty, unique labels. One table opens directly. Multiple tables default to tabs in one viewer. For batches use `ctx.output(name,{group: 'January'})` with `outputs.switcher.label`. Ungrouped tables remain available across groups. Within a group, matching column names let users click a nonblank value to inspect related rows in the first other matching table. Flag columns stay dedicated to flags.

Always `await out.row(values, options?)`. Values are positional and saved as text, nullish values become blanks. `out.rows` counts emitted rows. Row options include `style` and zero-based `cells: {2: 'warning'}` with styles good, warning, problem, info or muted. A declared `flags.column` is filled from `flags: ['Duplicate']`, replacing its supplied value. Keep its position in the values array. Map exact flag labels to `notes` for tooltips. Flag `tones` override longest matching `prefixTones`. Tone choices are good, warning, problem, info and neutral.

Use `ctx.kpi(label,number,tone?)` for metrics or omit for a table-only report. Optional `summary(params,config)` returns a short history label. For specialized paired reports declare `groups: {keys:1,context:[],categories:['Changed'],breakdown:'Changes'}` in the output call and use `await out.group('Changed',[2],[before,after])` with one or two value arrays and changed column indices. Use ordinary tables for simple comparisons.

## Complete example · compare two CSVs

**User** — Show unique rows and rows in both. Let me choose matching and output columns.

**Agent** — Should we remember those choices? If a key occurs twice on the left and once on the right, should we pair by file order and flag both results? Which side supplies displayed values for a pair?

**User** — Remember my choices. Pair in order, show the left row for matches, and flag duplicates. Also give me a switch to keep only the first occurrence per key.

**Confirmed rules** — Require the same header names, allowing different order. Exact text matching includes blanks, spaces and case. Extra records go to Unique with their side. Deduplication happens per file before pairing. Flags report duplication in the original data. The workflow author controls these rules.

Save as `compare-csv.ts`. The SQL ranks each occurrence within its key, then joins equivalent ranks so duplicates never produce a Cartesian product.

```ts
import { defineWorkflow, columnPicker, checkbox } from 'darttables'

function flags(left: boolean, right: boolean, count: number) {
  const labels = []
  if (count > 1) labels.push('Duplicate')
  if (!left) labels.push('Right only')
  if (!right) labels.push('Left only')
  return labels
}

const report = { flags: { column: 'Status', tones: { Duplicate: 'warning' as const } } }
const picker = { sources: ['left','right'], default: 'all', required: true }

export default defineWorkflow({
  api: 2, id: 'compare-exports', name: 'Compare CSV exports',
  tests: [() => {
    if (flags(true,false,2).join() !== 'Duplicate,Left only' || flags(true,true,1).length)
      throw Error('Unexpected comparison flags')
  }],
  sources: { left: {label:'Left', columns:[]}, right: {label:'Right', columns:[]} },
  setup: [
    columnPicker('match','Match on',picker),
    columnPicker('include','Output columns',picker),
  ],
  inputs: [checkbox('dedupe','Keep first occurrence per key')],
  outputs: { tables: { Unique: report, 'In both': report } },
  async run(ctx) {
    const {left,right} = ctx.src
    if (left.columns.length !== right.columns.length ||
        left.columns.some(c => !right.columns.includes(c)))
      throw Error('Use files with the same column names. Check Sources.')
    const match: string[] = ctx.setup.match
    const include: string[] = ctx.setup.include
    const columns = ['Status', ...include.map(c => c.toLowerCase() === 'status' ? 'Source Status' : c)]
    while (new Set(columns.map(c => c.toLowerCase())).size < columns.length) {
      const i = include.findIndex(c => c.toLowerCase() === 'status') + 1
      columns[i] = '_' + columns[i]
    }
    const unique = ctx.output('Unique',{columns})
    const both = ctx.output('In both',{columns})
    function ranked(s: typeof left) {
      const keys = match.map(c => s.field(c)).join(',')
      return `SELECT *, row_number() OVER (PARTITION BY ${keys} ORDER BY rid) AS seq,
        count(*) OVER (PARTITION BY ${keys}) AS copies FROM ${s.table}`
    }
    const equal = match.map(c => left.field(c,'a')+'='+right.field(c,'b')).join(' AND ')
    const values = include.map((c,i) =>
      `CASE WHEN a.rid IS NULL THEN ${right.field(c,'b')} ELSE ${left.field(c,'a')} END AS v${i}`)
    const sql = `WITH a AS (${ranked(left)}), b AS (${ranked(right)})
      SELECT a.rid AS l, b.rid AS r, a.copies AS lc, b.copies AS rc, ${values.join(',')}
      FROM a FULL OUTER JOIN b ON ${equal} AND a.seq=b.seq
      WHERE ?=0 OR coalesce(a.seq,b.seq)=1
      ORDER BY a.rid IS NULL, a.rid, b.rid`
    for await (const row of ctx.rows(sql, Number(ctx.params.dedupe))) {
      const out = row.l && row.r ? both : unique
      await out.row(['', ...include.map((_,i) => row['v'+i])], {
        flags: flags(!!row.l, !!row.r, Math.max(row.lc || 0, row.rc || 0))
      })
    }
    ctx.kpi('Unique',unique.rows)
    ctx.kpi('In both',both.rows)
  }
})
```

Test with headers `ID,Name`. Left rows `01,A`, `01,B`, `02,C`. Right rows `01,D`, `03,E`. Match on ID only and output both columns. In both has 01,A flagged Duplicate. Unique has 01,B flagged Duplicate and Left only, 02,C Left only and 03,E Right only. Deduplicating removes 01,B. An empty file with headers produces zero pairs. Different headers produce an actionable error.

## Final checks

- Install the exact file. Tests are zero-argument functions run before inputs are available. Assert pure helper behavior and throw Error on failure. Exercise the real workflow separately with tiny invented files. Check rows, order, counts, flags, empty results and agreed boundary cases.
- For a loader error check static imports, named exports, API version, default export and tests. For disabled Run inspect required fields, Sources and setup. For SQL errors check aliases, labels and bound arguments. For missing results verify every output handle was opened and every row write awaited.
- When repairing a workflow keep its ID, filename, input names and source roles stable. Ask for the exact error and a synthetic reproduction. Return the complete corrected file.
