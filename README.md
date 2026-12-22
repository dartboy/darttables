# DartTables Web • v0

A static, local-first workbook and workflow runner. Use current desktop Chrome or Edge on HTTPS or localhost. There is no server-side data service.

Browser tabs in the same profile share saved data. Run workflows independently in each tab. Open a workflow or History to see runs saved by other tabs. Edits and source changes do not sync live, so make those changes in one tab at a time and reload before editing in another. Close other DartTables tabs before restoring a backup, deleting history or clearing local data.

## Try the built application

Use Node 24 and npm. Install with `npm ci`, build with `npm run build`, then run `npm run preview`. Visit the printed loopback address and wait for **Available offline**. Use the same origin and browser profile on later visits. The preview process only serves static files. Opening index.html from disk does not provide an origin suitable for this app.

Development uses `npm run dev`. Test the downloadable guide, caching and offline behavior against a production build. Deploy only dist to a dedicated origin. Serve the headers in public/_headers, or configure equivalent response headers. The cross-origin isolation headers let the filter popup interrupt running SQLite searches via shared memory. Without isolation, queued searches can still be cancelled, but a running search finishes before the next one starts. Serve .wasm as application/wasm. Keep the origin stable across updates. Close older tabs to allow a new service worker to take over.

## Use the workspace

- **Background imports** keep running while you use Scratchpad, other tools or a different worksheet. A completed file opens automatically only if you stayed with that import. Use **Cancel import** to stop a single file. Workspace backup, restore and clearing wait for imports to finish.
- **CSV and XLSX previews** show up to 100 rows in Workbook. Inspect and copy cells while the row count rises. The grid keeps your selection and scroll position when loading finishes. If loading fails after the preview appears, use **Retry** or **Close**.
- XLSX opens the first visible sheet. Switching tabs prioritizes the selected sheet while previously opened sheets continue loading. Formula results may update after calculation.
- **Compare CSVs** lets you open both files at once. Each pane shows its own progress. Matching starts when both tables are ready.
- **Workbook** opens XLSX and ODS spreadsheets from the file picker or a drop. Worksheets share the top tab strip. Each square stack opens another workbook or the ordinary tables at the last tab used this session. The × on the first worksheet closes the whole workbook after confirmation. Select cells with the mouse or arrow keys and extend with Shift. Double-click or press Enter to edit in the formula bar. Press Enter to commit or Escape to cancel. Undo and redo apply across worksheets. Drag a column boundary to resize or double-click to fit. **Original colors** restores the workbook palette in dark mode.
- Drag table tabs in **Workbook** to reorder them. Drag a column heading to move its column. Worksheet letters travel with their columns so formulas and source addresses stay valid. Visible data downloads follow the displayed order. Native workbook copies and snapshot ranges use the original addresses.
- In an editable table, select a column by its heading and press **Delete** or **Backspace**. Click **delete column?**, press **Enter**, or press the deletion key again to confirm. **Escape** cancels. Undo restores the entire column. Tables keep at least one column.
- **Worksheet filters** search displayed results. Numeric comparisons use calculated values. In **Sheet options**, enable **Use first row as headers** or select a later row and choose **Use row … as header**. The header and rows above it stay visible during filtering. Click a column heading to select its displayed values. **Keep sections** retains recognized headings and sorts within sections. **Global sort** temporarily hides those headings. Joins use all data rows and create independent tables.
- **Save a copy** keeps the full workbook in original order with formulas, formatting, edits and widths. **Download** also offers visible data as values only (XLSX, CSV, TSV) and best-effort ODS conversion to XLSX. Conversion can lose unsupported formulas, styles or objects. Use native copies for preservation.
- Under **Actions**, **Open as table** and **Add to Sources** make independent snapshots. Select a range first or enter one such as `B3:G80`. The header row is the worksheet row number. Displayed text retains formatting like `00042`. Choose **Raw values** for the underlying values. Snapshots contain calculated results, with a warning before including stale results.
- **Search values** in a CSV column filter finds text anywhere in a value and ignores case. Turn on **Exact** to look up a full product code with matching capitalization and leading zeros. Pasting a tab- or newline-separated list automatically looks up each complete value. On indexed columns these exact lookups can skip directly to the matching entries.
- **Table files** support UTF-8 CSV or TSV with a header row. Each file becomes an editable sheet. Double-click a cell or press Enter to edit. Commit with Enter or blur. Escape cancels. Click a column name to select its values across all pages. CSV, TSV, XLSX and ODS downloads include the current filter and sort. Spreadsheet downloads store table values as text. Choose a new file to preserve the original.
- **Tools → Compare CSVs** accepts CSV or TSV files, pasted cells and copies of Workbook tables in either slot. Choose a matching column in each table to highlight matching, different and missing cells as in Scratchpad. The pair stays in this browser separately from Scratchpad history and is excluded from backups.
- **Actions → Join or compare sheets** appears with two open editable sheets. Select one column per sheet. Joins use exact matching across all rows. Duplicate keys multiply matches. Compare reports unmatched rows and changed common columns. Preview checks output size first.
- **Settings → Manage sources** opens Sources, which holds reusable reference files. Open them read-only or request an editable copy. Replacing a shared source updates all linked roles. Add a new source for independent data.
- **Workflow sources** import two files at a time across workflows in the same tab. Keep choosing files for other rows while they load. Each row shows its progress or queue status. Cancel any row independently. An XLSX or ODS file uses a slot while you select its worksheet and create a snapshot.
- **Custom Workflows** downloads the standalone guide. Install trusted TypeScript files together if they depend on one another. Reinstall to update. A valid replacement can disable incompatible dependents. Assign files on the workflow’s Sources tab, then enter inputs on Run. Results appear immediately and remain available in History. The first five installed workflows are pinned automatically. Manage shortcuts and their icons in Settings. Choose **Settings → View history** for all runs. **Delete history** removes runs and stored results while keeping independent copies. Use Open as sheet for an editable copy.
- **Settings** follows your browser’s color preference by default. Changing **Dark mode** saves your choice in the workspace. Select **Use browser preference** to follow the browser again.
- **Storage** reports origin use and persistence. Back up before changing origin, clearing site data or updating an experimental build. Restore replaces the active workspace. Only use trusted backups. These archives contain unencrypted table data, history, code and configuration. Keep original source files separately.

Try the built-in guide's first example with a CSV whose first line is `station,reading` and second line is `Hill,19`. Save the example as example.ts, install it and select this CSV from Sources. The expected result is one row.

## Scratchpad

Paste with **Cmd+V** or **Ctrl+V** outside an editor or dialog on any page. A value, a newline-separated list or tab-separated spreadsheet cells open immediately. Commas stay in the text. Pasted data is limited to 1,900 columns and 5 million cells. Click a column heading and copy, then paste, or choose **Make list** from the column menu to work with the filtered values in sort order across pages.

- Rename a paste above its grid. The first row stays in the data until you choose **Use first row as headers**. **Edit headers** accepts Tab, Enter and Escape. Downloads omit automatic letter headings by default. Set **Include headers** in Download to override this.
- Click the unique count to see repeated values. **Deduplicate** keeps the first spelling of each nonempty list value. **Deduplicate rows** removes identical multi-column rows. Both operate on the full input.
- **Compare tables** lets you paste a second table or a single list, or choose **Use saved table** to copy all rows from a Workbook table. **Use first row as headers** applies only to pasted data. Choose **Match by** on each side. A single list always matches its only column against the selected column in the first table.
- **Compare lists** beside a pasted list opens a matching paste area. Paste another list to see one result per distinct value. Counts, deduplication and comparison ignore capitalization, surrounding whitespace and empty list values. Punctuation matters. Each table has independent filters and sorting. Click a result count to filter by flag, then select the Value column and press Ctrl+C or Cmd+C to copy the filtered values.
- Click **Paste more values...** below either comparison input to edit the whole list, including filtered rows and other pages. The comparison updates as you type. Shift+Enter adds a line, Enter or clicking outside saves, and Escape cancels.
- Close either list or table with its circled X to keep the other one. Undo restores the comparison. Closing the last input leaves an empty Scratchpad and keeps the entry in History.
- **Open in Workbook** makes an independent editable tab with all rows and the current filters and sort. Use **Actions** to find it during comparison.
- **Back** keeps a paste in History. **Undo** removes the latest paste and returns to the previous view after any newer edits have been undone. Scratchpad keeps up to ten changes for undo in the current editing session.
- The latest 20 entries (including comparisons) stay in local browser storage across restarts. Delete an entry or use **Clear history** to remove them. Workspace backups omit Scratchpad data. Make a Workbook copy before restoring a backup or moving to a different browser.

## Navigate and edit

Use browser Back and Forward to revisit pages, open documents, worksheets, workflow tabs, runs and outputs. Bookmark a URL to return to the same view in this browser profile, including offline after the app is cached. A link identifies local data and cannot transfer it to another device. Closed documents take you to Closed sheets or Sources. Sorting, filtering, paging and selecting cells do not add browser history entries.

Press **Cmd+Z** on macOS or **Ctrl+Z** on Windows to undo a committed edit in the active table or workbook. Use **Cmd+Y** or **Ctrl+Y** to redo. Shift+Cmd+Z and Shift+Ctrl+Z also work. Inside a text field the browser handles text editing. A new edit after undo clears the redo history.

Drag across data cells or hold Shift while clicking or pressing the arrow keys to select a rectangle. Press Escape to collapse it. Use **Cmd+C** or **Ctrl+C** to copy tab-separated cells in display order, without headings or row numbers. Click a row number to select the row. Hold **Cmd** on macOS or **Ctrl** on Windows and Linux while clicking cells, row numbers or column headers to add or remove them. Selections can span tables on the same page. A plain click replaces the selection, and clicking empty space clears it.

Copy skips completely unselected rows and columns. For multiple tables, copied cells line up by position in each sorted, filtered result across pages. Unselected intersections remain blank. The copy notification counts values for individual picks and single columns, or rows for whole rows and multi-column blocks.

In worksheets, Cut and Delete affect only selected cells. Paste starts at the active cell. Copying a workbook rectangle preserves original inputs, including formulas, up to 50,000 cells.

## Filter a table

Click a column name or worksheet letter and press **Cmd+C** or **Ctrl+C** to copy all matching values in the current order, including rows beyond the current page. Worksheet copies skip configured headers, hidden rows and recognized section headings.

Use the down arrow beside the heading to sort as text (**A → Z** or **Z → A**) or numerically (**0 → 9**). Choose **Filter…** below the divider to select values or add conditions. An empty checklist shows every value. Search narrows the choices. Paste multiple lines or spreadsheet cells to look up exact values. **All** and **None** affect the search results. **Invert** flips the whole checklist. To exclude a workflow badge, check it and invert. This also hides rows carrying that badge alongside others.

Outside Scratchpad, use **Filter** above the table for conditions involving different columns. Add conditions inside a group and use **Add group** for a new set of parentheses. Click `&` or `||` to switch between AND and OR. AND takes precedence within and between groups. The preview shows how the rules combine. Rows must also match the column filters and row search.

Choose **Apply** to commit, or press Escape to discard changes. Apply skips empty conditions, invalid numeric comparisons and groups with no valid conditions. **Clear** resets the open editor. **Clear all filters** resets the table immediately. Filters on tables, worksheets and sources stay in the workspace across sessions, with no limit on the number of filtered tables. Workflow and list filters belong to the current results. Filtering affects table downloads and the list tools’ result copies. Joins, workflow runs and editable copies still use the full data.

## Privacy and limits

Application assets are self-hosted. Imported files, queries and workflow results use local browser storage. No telemetry or accounts. A host still receives normal static asset requests and controls the JavaScript that runs on its origin. Workflow files are trusted executable code, including initialization and tests. Workers and content policy reduce risk but do not isolate arbitrary code from the origin's storage. Use reviewed code and trusted hosting.

Clearing browser data can remove the workspace. Persistence can be declined. Disk use includes indexes and temporary files. Avoid private browsing for large imports. Backup requires enough space for an additional copy. Rollback of interrupted writes depends on browser and storage behavior. This version is experimental. Original workbooks are retained in browser storage, with edits stored separately. Reopen or delete closed workbooks from **Closed sheets**. Workspace backups include originals and committed edit history.

### Spreadsheet compatibility

- Use standard, unencrypted XLSX and ODS packages. The app does not execute embedded code, external connections or macros. Keep original documents and check important results in the originating spreadsheet application.
- The initial functions are listed in [the plan](XLSX-ODS-PLAN.md). Enter formulas with Excel-style A1 references and comma separators in both formats. Unsupported formulas and dependent results are marked. Shared formulas, array formulas, named ranges and more complex expressions can require cached values. Formatting, date handling, type coercion and lookup semantics have partial compatibility.
- Simple numeric conditional styles are shown. Charts, images and pivot tables are retained as package parts without rendering. Saving can be blocked for signed documents, complex edited cells, repeated ODS rows, new ODS rows or formulas that cannot be safely translated. Download a snapshot for a values-only alternative.
- Limits include 128 MB per file, 256 MB of uncompressed data, 160 MB per part, 4,096 archive entries and 1.5 million populated cells per worksheet. Snapshots allow 1,900 columns and 1.5 million cells. Edits allow 50,000 cells per operation and 8 million serialized history characters per workbook. Available browser memory can impose lower limits.

## Verification

- `npm test` runs unit tests. Use `npm run test:spreadsheet` for the workbook suite alone.
- `npm run bench:preview` measures the first visible cells and full load time for a CSV, two simultaneous CSVs and an XLSX workbook.
- `npm run bench:spreadsheet` builds and measures ten Chrome drops per format on macOS or Linux. See [the results](BENCHMARKS.md#spreadsheet-opening).
- `npm run verify` builds, runs tests and exercises a temporary Chrome profile on loopback. Requires Google Chrome.
- `npm run bench -- 2` compares independent browser databases with five 2 MB files. Replace 2 with 1000 for the full synthetic benchmark.
- `npm run build && npm run bench -- 2 --app` exercises the actual app with independent databases and an offline workflow. See BENCHMARKS.md.
- `npm run check` checks available Git history, source and dist. Set DARTTABLES_DENYLIST to an external UTF-8 file of literal terms, one per line. Run `npm run check -- --release` before sharing. Review source and release assets manually as well. A term scan cannot identify all sensitive logic or secrets.

SQLite is the only database shipped in dist. DuckDB is a development dependency for comparative measurements. Workflow API 1 is supported together with version 0. The standalone guide in public/workflow_guide.md must include the current tools/example.ts and src/api.d.ts verbatim. Keep incompatible changes behind a new contract version. See tools/evaluation.md for the evaluation protocol.
