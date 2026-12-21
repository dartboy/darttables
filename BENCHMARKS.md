# Browser engine qualification

Use a clean Chromium profile, 16 GB reference machine and identical synthetic UTF-8 files. Generate five independent files of at least 1,000,000,000 bytes each, in bounded chunks. Include duplicate keys, missing matches, blank fields and uneven groups. Preserve leading zeros. Keep one persistent database per source. Never time a full in-memory file read as a streaming import.

1. Time preview (<1 s), parse and persist (<120 s per source, <600 s total), record bytes, then reopen in a fresh worker. Measure index preparation separately.
2. Check a single edit and rollback, sorted page (<200 ms), small indexed lookup (<1 s), million-row grouped query (<7 s warm) and five-way aggregate (<30 s provisional). Verify expected counts independently. Compare cold and repeated runs. Record disk amplification and peak memory (2 GB provisional).
3. Exercise unrelated sheet reads during joins, interrupted imports, repeated jobs, quota errors, persistence refusal, cold offline startup and competing tabs. Run small smoke cases before full qualification. Reject incorrect results or lost data regardless of speed.
4. Compare SQLite and DuckDB independently. Prefer one engine and the least maintenance. Explore a split only if neither qualifies. Do not infer large-scale results from smoke runs.

## First full measurement

Chrome 159, 16 GiB Mac, clean temporary regular profile. Five 1,000,000,013-byte CSVs with 10 million rows each. Each engine reopened one database containing five tables in a new worker. Both engines returned 9,999,992 joined rows, two lookup hits and 200 sorted page rows. Both rolled back a test edit.

| Measurement | SQLite 3.55.0-build1 | DuckDB WASM 1.32.0 |
|---|---:|---:|
| Import total | 291.593 s | 40.747 s |
| Slowest file | 61.114 s | 8.863 s |
| Index total | 16.751 s | 23.368 s |
| Lookup | <1 ms | 1 ms |
| Sorted page | 11 ms | 52 ms |
| Million-row grouping | 264 ms | 138 ms |
| First join | 19.914 s | 4.658 s |
| Repeat join | 20.095 s | 4.195 s |
| Approximate origin storage | 6.49 GB | 3.16 GB |
| Peak sampled Chrome process RSS sum | 1,356,256 KiB | 3,117,328 KiB |

Use SQLite for the v0 web app. DuckDB was faster at ingestion and analytics and used less disk. SQLite met the time targets with lower observed memory, supports the existing query and custom-function model and keeps the delivered engine small. DuckDB remains a benchmark-only dependency. Avoid a second shipped engine.

This is a single synthetic comparison. RSS sums may double-count shared pages. The preview timer covers a prefix read only. This grouping query is simpler than a production workflow. The app uses separately attached source databases and lazy computed keys, so the table above does not qualify those workloads. Verify those separately. In a private browser context both engines exhausted the available quota. A temporary regular profile reported 10 GiB. Always check quota and handle write failures.

## End-to-end offline application run

Using the same synthetic data and hardware, the production app ingested five separate sources in 62.694, 59.677, 62.207, 62.709 and 58.167 seconds (305.454 s total). After an offline reload a newly installed TypeScript workflow attached the independent source databases. An unrelated sheet opened in 77 ms while the run was active. First execution including lazy key preparation took 224.085 s. Reusing the indexes took 14.896 s. Both executions returned exactly 9,999,992 matches. Reported origin usage after the second run was approximately 7.70 GB. These are measurements of a single synthetic shape. Different column widths, key counts and join cardinalities can substantially change the result.

## Spreadsheet opening

Run `npm run bench:spreadsheet` with Node 24, desktop Chrome and `ps` available. The benchmark builds the production app, opens a temporary Chrome profile for each format, and drops the same generated two-sheet file ten times. It starts with a loaded application, times the drop through a frame after cells A2 and B10 have text, then closes the workbook. The first sheet has 60,002 rows of text and numbers with randomized long identifiers. The benchmark includes browser storage and worker startup. It stops before background parsing finishes. Large shared string tables, complex formulas and dense formatting may change results.

| Format | Bytes | Median | Slowest | Runs above 2 s | Baseline RSS | Peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| XLSX | 10,631,466 | 296 ms | 328 ms | 0/10 | 1,064 MiB | 1,174 MiB |
| ODS | 9,981,332 | 329 ms | 360 ms | 0/10 | 1,048 MiB | 1,184 MiB |

These local macOS measurements sample summed Chrome process resident memory every 100 ms. Shared pages can count multiple times. Figures include browser overhead and exclude the Node fixture generator. They measure the opening window only.

## Legacy Compare CSVs workflow

These measurements cover the retired workflow fixture. The Tools page uses Scratchpad’s table comparison.

Run `npm run bench:compare -- 10000000 1000 100` for sparse changes, or `npm run bench:compare -- 1000000 1 1000` for wide records with every match changed. Arguments are row count, change interval and bytes per record. Each trial generates two temporary sorted CSVs with an ID, Price and context field. It checks the change counts, the first page's total and exported line count in isolated Chrome storage. Both fixtures also exercise a duplicate key, an addition and a removal.

| Per source | Imports combined | Indexes | Compare and save | Export | Peak sampled process RSS | Origin usage including export |
|---|---:|---:|---:|---:|---:|---:|
| 10M rows, 1 GB, 9,999 changed | 115 s | 7 s | 74 s | <1 s | 544,288 KiB | 2.60 GB |
| 1M rows, 1 GB, 999,997 changed | 16 s | 2 s | 39 s | 13 s | 523,168 KiB | 6.19 GB |

These single-run measurements use rounded elapsed seconds and sample the largest individual Chrome process every two seconds. The two exports contained 20,001 and 1,999,997 lines including their headers. The fixtures have no embedded newlines. Unsorted keys, more columns and different browser storage quotas can change throughput and space requirements.

## Fixed file previews

Run `npm run bench:preview` with Chrome installed. The timer starts when the file input changes. The first measurement samples the first visible data cell on an animation frame. The second waits for the loading indicator to clear. In Compare CSVs this measures both imports and excludes subsequent matching. The browser smoke tests separately check that preview cells can be selected and copied.

Local runs on an Apple M2 with headless Chrome 159 used fresh profiles and synthetic files. Each CSV contained 999,999 two-column records. The XLSX fixture had 56,002 rows on its first sheet and a small second sheet.

| Input | First visible cells (ms) | Imports ready (ms) |
| --- | --- | --- |
| Workbook CSV, 100 MB | 74, 174 | 4,468, 8,255 |
| Compare CSVs, two 100 MB inputs | 142, 197 for both panes | 15,412, 12,128 |
| Workbook XLSX, 9.92 MB | 960, 745, 408 | 2,024, 1,841, 1,259 |

Before the change the same single CSV showed its first cells after 4,337 ms in one run. XLSX already had an early view. These samples show time to first data on this machine. They do not establish a speedup for full imports or a guarantee for other files.

## CSV filter popup

Run `npm run bench:filters` with Node 24 and desktop Chrome. The script builds the production app, generates a 1,000,000,024-byte CSV in chunks and imports it into a temporary Chrome profile. Set `FILTER_ROWS=100000` for a quick check. The default 10 million rows cycle through 20 statuses and have sequential zero-padded unique codes plus an 85-character description. Timing starts at the Filter button click, search input event or Show more click and ends on an animation frame with the expected checkbox in the DOM. The script checks the status count and second page size. Reloading discards the worker cache and retains the database.

Headless Chrome 159 on macOS, in milliseconds. Each column represents one run. The final build also bounds the merge for previously selected choices. The baseline used the same harness on commit `ec33a7e`. These are illustrative observations, not statistically stable estimates. Other local browser tests or imports overlapped parts of the runs.

| Operation | Baseline | Initial optimization | Final build |
| --- | ---: | ---: | ---: |
| First status popup | 4,957 | 27 | 25 |
| Reopen status | 4,507 | 26 | 24 |
| Search for S17 including debounce | 9,777 | 11 | 7 |
| First code popup including index construction | 6,959 | 3,261 | 3,561 |
| Next 200 codes | 4,826 | 11 | 25 |
| Reopen code | 6,528 | 29 | 23 |
| Status after reload | 4,252 | 23 | 14 |
| Code after reload | 6,561 | 28 | 27 |

The first code popup missed the provisional two-second goal. Building a persistent index trades first-use time and disk space for subsequent reads. Cached opens and search met 50 ms, the reloaded indexed lookup met 200 ms and pagination met 100 ms. The stopwatch excludes CSV import, which now gathers counts for up to eight short, repetitive columns in files of at least 1 MB. Existing datasets can populate counts on their first unfiltered lookup. Filter combinations and substring searches over millions of distinct values may still scan large amounts of data.

For datasets with at least 50,000 rows, the worker can retain up to 32 small count dictionaries and create up to two filter indexes. Index creation requires at least 256 distinct values in a 512-row sample, estimated growth at most 384 MiB per index and free quota above three times that estimate. These are per-dataset limits. A skipped index leaves the ordinary query available. The viewer cache separately retains at most 64 entries with an estimated 4 MiB total budget. Edits invalidate counts and cached pages transactionally. SQLite maintains indexes automatically.

### Searching an indexed code column

The same benchmark now also searches the reloaded code column. A run on 10 million rows in headless Chrome 159 on macOS produced these timings.

| Operation | Elapsed (ms) |
| --- | ---: |
| Type C099999 and show the final 100 codes, including debounce | 1,289 |
| Extend to C09999999 using the complete 100 matches | 22 |
| Replace a running search for missing with an exact lookup of C00000123, including toggle | 34 |
| Look up C09999999 in Exact mode | 29 |

The harness checks for a SQLite interrupt response on runs of at least one million rows. The interruption requires the cross-origin isolation headers in `public/_headers`. A separate one-million-row trial found the last 100 codes in 283 ms, compared with 1,584 ms before these search changes. These are single observations and include browser scheduling.

Contains searches can still scan the entire index when matches are rare. SQL checks literal substrings before grouping and falls back to JavaScript for Unicode casing where needed. Only complete results from the beginning of a search with up to 2,048 entries are eligible for refinement within the existing cache budget. A full first page with more results available cannot establish that a longer query has no matches. Exact uses case-sensitive equality and can seek directly on the existing column index.
