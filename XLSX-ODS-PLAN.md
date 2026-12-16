# DartTables — Excel and OpenDocument spreadsheet support

## 1. Product vision

DartTables should become a fast, local-first spreadsheet viewer and editor. A user should be able to drop an `.xlsx` or `.ods` file into the application and immediately begin exploring it, with the option to extract data into DartTables for analysis and workflows.

The first release will establish two complementary experiences.

| Capability | Spreadsheet view | DartTables view |
|---|---|---|
| Original worksheet layout | Yes | Tabular data |
| Multiple worksheets | Yes | Independent tables |
| Cell editing | Yes | Yes |
| Formula recalculation | Yes | Calculated values |
| Original formatting | Progressive support | DartTables styling |
| Joins, comparisons and workflows | Via extracted tables | Yes |
| Export | Preserved workbook copy | XLSX, ODS, CSV, TSV |

**Performance target:** First readable rows within two seconds for representative 10 MB workbooks on your Mac.

## 2. User experience

### Opening a workbook

- Support drag-and-drop and file selection for `.xlsx` and `.ods`.
- Immediately display the first visible worksheet.
- Provide worksheet tabs along the bottom, preserving original names and order.
- Load additional worksheets on demand, including dependencies needed for formulas.
- Display background loading progress without interrupting navigation.
- Retain recent workbooks and unsaved edits across browser sessions.

### Spreadsheet interface

Build a dedicated spreadsheet view consistent with the existing DartTables theme.

- Excel-style column letters and row numbers.
- Virtualized horizontal and vertical scrolling.
- Cell selection, range selection, keyboard navigation and clipboard operations.
- Formula bar showing the selected cell's underlying value or formula.
- Double-click or press Enter to edit, Escape to cancel.
- Undo and redo.
- Original column widths, row heights, merged cells, hidden rows and columns, and frozen panes.
- Basic fonts, colors, fills, borders, alignment and number formatting.

Introduce conditional formatting incrementally, beginning with simple cell-value comparisons. Preserve unsupported rules in saved workbook copies.

### DartTables integration

Provide **Open as table** and **Add to Sources** actions.

Users can select a worksheet or range, choose the header row and preview the resulting table before importing.

- Default to displayed text, preserving values such as `00042`.
- Offer raw values for calculations.
- Create independent snapshots of calculated values.
- Reuse existing SQLite storage, filtering, joins, comparisons and workflow functionality.

## 3. Technical architecture

Maintain the existing React, Vite, SQLite WASM and browser-local storage architecture.

```text
XLSX / ODS file
       │
       ▼
Spreadsheet worker
       │
       ├── Format-specific reader and writer
       ├── Shared workbook model
       ├── Formula engine
       └── Original file and edit history
                │
                ├── Spreadsheet viewer and editor
                │
                └── Extracted table
                         │
                         ▼
                  Existing SQLite engine
                         │
                         ▼
                  DartTables workflows
```

### Workbook processing

- Introduce a dedicated persistent spreadsheet worker, separate from existing database jobs.
- Use [fflate](https://github.com/101arrowz/fflate) for ZIP processing and [saxes](https://github.com/lddubeau/saxes) for incremental XML parsing.
- Implement separate XLSX and ODS adapters behind a shared workbook interface.
- Prioritize workbook metadata, visible cells, required strings and styles before processing the remaining content.
- Store original files in OPFS and persist workbook metadata and edits through the existing workspace storage layer.
- Represent edits separately from the original document to support recovery and faithful saving.
- Cache parsed worksheet regions and transfer only requested viewport data to React.

### Internal interfaces

Introduce shared types for `Workbook`, `Worksheet`, `Cell`, `CellStyle`, `CellRange`, `FormulaResult` and `WorkbookEdit`.

The spreadsheet worker will expose operations for opening workbooks, retrieving viewport regions, editing ranges, recalculating formulas, extracting tables, saving copies and closing workbooks.

Existing workflow APIs and table storage remain compatible. Extend backup and restore to include workbook originals and edit history, with backward compatibility for existing backups.

### Dependencies and privacy

- Use permissively licensed open-source dependencies.
- Bundle dependencies locally for offline operation.
- Preserve the existing content security policy.
- Never upload workbook contents or execute macros, embedded scripts or external data connections.
- Reject malformed archives and enforce decompression and resource limits.

## 4. Formula support

Implement a shared formula parser, dependency graph and calculation engine, with format-specific translation for Excel formulas and OpenFormula.

Use [Microsoft's alphabetical function reference](https://support.microsoft.com/en-us/excel/excel-functions-alphabetical) as the Excel compatibility reference. Use selected functions from [Formula.js](https://github.com/formulajs/formulajs) where their behavior passes compatibility tests.

### Initial function coverage

| Category | Functions and operators |
|---|---|
| References | A1, absolute and mixed references, ranges, cross-sheet references |
| Arithmetic | `+`, `-`, `*`, `/`, `^`, `%`, parentheses |
| Text | `&`, `CONCAT`, `CONCATENATE`, `TEXTJOIN`, `LEFT`, `RIGHT`, `MID`, `LEN`, `TRIM`, `UPPER`, `LOWER`, `SUBSTITUTE`, `TEXT` |
| Aggregation | `SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, `COUNTA`, `COUNTBLANK` |
| Conditional | `IF`, `IFS`, `IFERROR`, `AND`, `OR`, `NOT`, comparisons |
| Conditional aggregation | `SUMIF`, `SUMIFS`, `COUNTIF`, `COUNTIFS` |
| Lookups | `VLOOKUP`, `XLOOKUP`, `INDEX`, `MATCH` |
| Numeric | `ROUND`, `ROUNDUP`, `ROUNDDOWN`, `ABS`, `INT`, `MOD`, `VALUE` |
| Dates | `DATE`, `YEAR`, `MONTH`, `DAY`, `TODAY`, `NOW` |

Support equivalent ODS expressions where available.

### Recalculation behavior

- Display cached formula results immediately when available.
- Calculate supported formulas locally, including formulas without cached results.
- Recalculate affected dependencies after each committed edit.
- Detect circular references and propagate spreadsheet errors.
- Preserve unsupported formulas and their original cached values.
- Clearly flag potentially stale results, including dependent cells.
- Require explicit acknowledgement before exporting or extracting affected results.

For example, editing `A2` from `Nick` to `John` must immediately update a dependent cell containing `=A2&" Smith"` from `Nick Smith` to `John Smith`.

## 5. Saving and compatibility

### Workbook copies

**Save a copy** will preserve the original file format and leave the original file untouched.

Patch edited cells, formulas and affected cached results into the original document package. Preserve untouched worksheets, charts, drawings, styles, conditional formatting and other unsupported content wherever safe.

If an edit cannot be serialized faithfully, explain the limitation before saving and offer a table export. Never silently discard workbook features.

### Table exports

Allow DartTables users to export the current filtered and sorted table into a new `.xlsx` or `.ods` workbook, retaining the existing CSV and TSV options.

### First-release boundaries

| Feature | First release |
|---|---|
| XLSX and ODS viewing and editing | Included |
| Formula calculation | Initial function set |
| Basic conditional formatting | Included |
| Advanced conditional formatting | Preserve and extend later |
| Charts and images | Preserve, rendering deferred |
| Pivot tables | Preserve, editing deferred |
| Structural row and column insertion | Deferred |
| Full Excel function compatibility | Incremental |
| Password-protected files | Explain unsupported format |
| Legacy XLS, XLSB and XLSM | Deferred |
| ODT and ODP documents | Outside spreadsheet scope |

## 6. Implementation sequence

| Milestone | Deliverable |
|---|---|
| **1. Foundation and performance** | Workbook model, XLSX and ODS readers, worker infrastructure, first-viewport benchmark |
| **2. Spreadsheet viewer** | Virtualized grid, worksheet tabs, navigation, original layout and basic styles |
| **3. Formula engine** | Expression parsing, initial functions, dependency tracking and error handling |
| **4. Editing** | Formula bar, cell edits, clipboard, undo, redo and persistent recovery |
| **5. DartTables integration** | Range extraction, Sources, workflows and table exports |
| **6. Workbook saving** | Format-preserving copies, conditional formatting and compatibility warnings |
| **7. Release verification** | Performance, fidelity, offline operation, backup and regression testing |

The first milestone must demonstrate the fast-opening architecture before substantial investment in rendering or editing.

## 7. Testing and acceptance criteria

Generate synthetic workbook fixtures during tests to comply with the repository's existing restriction on committed spreadsheet files.

- **Performance:** Measure time from file drop to first readable viewport across ten runs of representative 10 MB XLSX and ODS files. Target a median below two seconds with the application already loaded. Report slower runs and peak memory.
- **Rendering:** Verify worksheet positions, sparse cells, merged ranges, dimensions, dates, percentages and leading zeros.
- **Formulas:** Test supported functions, cross-sheet dependencies, recalculation, missing cached values, errors and circular references.
- **Editing:** Verify undo, redo, clipboard, reload recovery and independent table snapshots.
- **Round-trip fidelity:** Reopen saved copies and compare untouched document components, formulas, formatting and edited values. Validate representative output in Excel and LibreOffice.
- **Offline:** Repeat opening, editing, calculating and saving without network access.
- **Regression:** Preserve all existing CSV, TSV, workflow, storage and backup tests.

### Local development commands

```bash
cd ~/Documents/code/darttables-web
npm run dev
```

### Existing verification commands

```bash
npm test
npm run verify
npm run build
npm run preview
```

### New commands to introduce

```bash
npm run test:spreadsheet
npm run bench:spreadsheet
```

## 8. Agreed defaults

- Fast workbook viewing is the highest priority.
- XLSX and ODS are first-class formats.
- Formula recalculation and direct cell editing are required for the first release.
- Interactive analysis and reusable workflow Sources receive equal priority.
- Spreadsheet fidelity will improve incrementally while preserving unsupported original content.
- Processing remains local, offline-capable and independent of paid services.
- The two-second opening target is a benchmark to validate during implementation, not an established performance result.

All seven milestones have implementation and test coverage. See [compatibility notes](README.md#spreadsheet-compatibility) and [benchmark results](BENCHMARKS.md#spreadsheet-opening). Native Excel and LibreOffice validation remains outstanding.
