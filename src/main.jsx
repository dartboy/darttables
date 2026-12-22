import { useImports } from './useImports.js'
import { Progress } from './Preview.jsx'
import { snapshot } from './pairedSources.js'
import { SelectionMain } from './Selection.jsx'
import { MakeList } from './Filters.jsx'
import Scratchpad, { CompareCSVs } from './Scratchpad.jsx'
import { useScratch } from './useScratch.js'
import { Toolbar, Menu, OptionsMenu } from './Toolbar.jsx'
import { sidebarIcon } from './icons.jsx'
import { Undo2, Redo2 } from 'lucide-react'
import Tabs from './book/Tabs.jsx'
import { useNavigation } from './useNavigation.js'
import { useEditHistory, shortcut } from './useEditHistory.js'
import { CompareLists, DropDuplicates } from './ListTools.jsx'
import Viewer from './book/Viewer.jsx'
import { client } from './book/client.js'
import { TableNumberActions } from './NumberActions.jsx'
import Grid, { forgetSheet } from './Grid.jsx'
import React, { useState, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { appendRun, job, read, retireComparison, save, stop } from './jobs.js'
import Workflows, { PinSettings, WorkflowActions } from './Workflows.jsx'
import { pinState, linkedRoles, workflowSourceTasks } from './workflowState.js'
import About from './About.jsx'
import Brand from './Brand.jsx'
import './style.css'
const exclusive = (fn) => navigator.locks.request('maintenance', fn)
// Serialize startup with destructive actions. New tabs can join the workspace
// while an action runs, but cannot read or change anything until it finishes.
const workspaceGate = (fn) => navigator.locks.request('workspace-start', fn)
async function alone() {
  const { held } = await navigator.locks.query()
  return held.filter((lock) => lock.name === 'workspace').length === 1
}
function onlyTab(fn) {
  return workspaceGate(async () => {
    if (!(await alone())) throw Error('Close other DartTables tabs and try again.')
    return exclusive(fn)
  })
}
const empty = { sheets: [], modules: {}, runs: [] }
const picker = (name) => showSaveFilePicker({ suggestedName: name })
const browserTheme = matchMedia('(prefers-color-scheme: dark)')
function subscribeTheme(listener) {
  browserTheme.addEventListener('change', listener)
  return () => browserTheme.removeEventListener('change', listener)
}
function applyTheme(dark) {
  const html = document.documentElement
  html.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(html).backgroundColor
}

function App({ initial }) {
  const [state, set] = useState(initial),
    ref = useRef(initial)
  const prefersDark = useSyncExternalStore(subscribeTheme, () => browserTheme.matches)
  const darkMode = state.darkMode ?? prefersDark
  useLayoutEffect(() => applyTheme(darkMode), [darkMode])
  const [error, fail] = useState('')
  const { route, navigate, go, pageHref, openDocument, lastTable, navigation } = useNavigation(
    ref,
    update,
    publish,
    fail,
  )
  const { page } = route
  const [busy, status] = useState(''),
    [revision, reload] = useState(0)
  const [grid, show] = useState(),
    [storage, info] = useState({}),
    [offline, ready] = useState(false)
  const [attempt, retryBook] = useState(0)
  const fresh = useRef(new Map())
  const sourceDrop = useRef(null)
  const active = route.active
  const { sheets, books = [] } = state,
    book = books.find((b) => b.id === active),
    sheet = sheets.find((s) => s.id === active && !s.closed)
  function publish(patch) {
    ref.current = { ...ref.current, ...patch }
    set(ref.current)
  }
  async function saveRun(result, setup) {
    const runs = await appendRun(result, setup)
    const patch = { runs }
    if (setup) patch.workflowSetup = { ...ref.current.workflowSetup, [result.file]: setup }
    publish(patch)
  }
  function update(patch) {
    const next = { ...ref.current, ...(typeof patch === 'function' ? patch(ref.current) : patch) }
    const previous = ref.current
    ref.current = next
    set(next)
    return save(next, previous).catch((e) => fail('Workspace could not be saved. ' + e.message))
  }
  // Detaching a viewer must not stop its scans. Keep one idle workbook
  // for quick return, and close older workers as their last scan finishes.
  function releaseBook(id) {
    fresh.current.get(id)?.close()
    fresh.current.delete(id)
  }
  function trimBooks(current) {
    let kept = false
    for (const [id, api] of [...fresh.current].reverse()) {
      if (id === current || api.loadSheet.pending()) continue
      if (kept) releaseBook(id)
      kept = true
    }
  }
  function keepBook(item, api, foreground) {
    if (item.format === 'xlsx') {
      api.loadSheet.onIdle = () => trimBooks(ref.current.active)
      if (!foreground) api.loadSheet.prefetch(item.first)
    } else if (!foreground) return api.close()
    fresh.current.set(item.id, api)
  }
  const { tasks, importFiles, opening, select, remove, handoff, setHandoff } = useImports({
    page,
    navigation,
    update,
    openDocument,
    fail,
    keepBook,
  })
  useEffect(() => {
    for (const id of fresh.current.keys()) {
      const item = books.find((b) => b.id === id && !b.closed)
      if (!item) releaseBook(id)
      else if (item.format !== 'xlsx') {
        if (active === id) fresh.current.delete(id)
        else releaseBook(id)
      }
    }
    trimBooks(active)
  }, [active, books])
  function change(id, patch) {
    update({ sheets: ref.current.sheets.map((s) => (s.id === id ? { ...s, ...patch } : s)) })
  }
  function activate(id) {
    change(id, { closed: false })
    openDocument(id)
  }
  function add(s, open = true) {
    update({ sheets: [...ref.current.sheets, s] })
    if (open) activate(s.id)
  }
  async function perform(label, fn) {
    fail('')
    status(label)
    try {
      return await fn()
    } catch (e) {
      if (e.name !== 'AbortError') fail(e.message)
    } finally {
      status('')
    }
  }
  function deleteHistory() {
    if (
      !confirm(
        'Permanently delete all workflow runs and their stored results? Independent copies, tables, sources and workflow settings will be kept.',
      )
    )
      return
    return perform('Deleting history', () =>
      onlyTab(async () => {
        const current = await read()
        const keep = new Set([...current.sheets, ...(current.books || [])].map((s) => s.id))
        const ids = new Set(
          current.runs.flatMap((run) => run.outputs.map((o) => o.id)).filter((id) => !keep.has(id)),
        )
        const root = await navigator.storage.getDirectory()
        const tables = await root.getDirectoryHandle('tables', { create: true })
        const runs = []
        await save({ ...current, runs }, current)
        ref.current = { ...ref.current, runs }
        set(ref.current)
        let failures = 0
        for (const id of ids) {
          try {
            await tables.removeEntry(id, { recursive: true })
          } catch (e) {
            if (e.name !== 'NotFoundError') failures++
          }
        }
        if (failures)
          throw Error('History cleared. Some result files could not be removed. Reload to retry cleanup.')
      }),
    )
  }
  useEffect(() => {
    if ('serviceWorker' in navigator && import.meta.env.PROD)
      navigator.serviceWorker
        .register('./sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then(() => ready(true))
        .catch((e) => fail(e.message))
  }, [])
  useEffect(() => {
    Promise.all([navigator.storage.estimate(), navigator.storage.persisted()]).then(([s, p]) =>
      info({ ...s, p }),
    )
  }, [page, busy, tasks.length])
  useEffect(() => {
    let live = true
    show(null)
    if (page !== 'Workbook' || !sheet) return
    const timer = setTimeout(
      () =>
        job({ action: 'page', sheet })
          .then((r) => {
            if (live) {
              if (sheet.offset && sheet.offset >= r.total) change(sheet.id, { offset: 0 })
              else show({ ...r, sheet, revision })
            }
          })
          .catch((e) => {
            if (live) fail(e.message)
          }),
      sheet.filter ? 200 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [page, sheet, revision])
  const mutate = (action, extra) =>
    perform('Saving', async () => {
      const patch = await job({ action, sheet, ...extra })
      if (patch) change(sheet.id, patch)
      reload((n) => n + 1)
    })
  function output(name, request) {
    return perform('Building sheet', async () => {
      const id = crypto.randomUUID()
      const meta = await job({ ...request, target: id }).catch(async (e) => {
        await job({ action: 'remove', sheet: { id } }).catch(() => {})
        throw e
      })
      add({ id, name, ...meta })
    })
  }

  const loaded = grid?.sheet === sheet && grid?.revision === revision
  const preview = opening || (handoff && handoff.sheet.id === active && !loaded ? handoff : null)
  useEffect(() => {
    if (handoff && (loaded || handoff.sheet.id !== active)) setHandoff(null)
  }, [handoff, loaded, active])
  const displayed = preview?.sheet ?? sheet
  const available = (a) => !preview && !busy && loaded && grid[a]
  useEditHistory(page === 'Workbook' && sheet && !sheet.source, (a) => {
    if (available(a)) mutate(a)
  })
  async function saveWorkflowTable(file, name, table) {
    const current = ref.current
    const fields = { ...current.workflowTables?.[file] }
    if (table) fields[name] = table
    else delete fields[name]
    const workflowTables = { ...current.workflowTables, [file]: fields }
    await save({ workflowTables }, current)
    ref.current = { ...ref.current, workflowTables }
    set(ref.current)
  }
  async function saveScratch(key, entries) {
    // Publish the new dataset references only after the metadata transaction commits.
    await save({ [key]: entries }, {})
    ref.current = { ...ref.current, [key]: entries }
    set(ref.current)
  }
  const scratchProps = { navigation, saveScratch, update, route, navigate, perform, fail, busy, add, state }
  const scratch = useScratch(scratchProps)
  const comparison = useScratch(scratchProps, true)
  const background = [...tasks, ...comparison.imports.filter(Boolean)]
  const importing = background.some((t) => t.cancel && !t.error)
  const workflow = state.catalog?.[page]
  // Preserve unsaved form inputs when a paste temporarily takes over the page.
  const formRoute = page === 'Scratchpad' ? scratch.origin : route
  const formPage = formRoute?.page
  const sourceTasks = workflowSourceTasks(state, formPage, tasks)
  const workflowImports = tasks.some((t) => t.assignment)
  function navItem(name, label = name) {
    const Icon = sidebarIcon(name, state.workflowIcons?.[name])
    return (
      <a
        key={name}
        href={pageHref(name)}
        aria-current={page === name ? 'page' : undefined}
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          go(name)
        }}
      >
        <Icon size={17} strokeWidth={1.7} />
        <span>{label}</span>
      </a>
    )
  }
  const tabs = sheets.filter((s) => !s.closed)
  const choices = [
    ...tabs,
    ...books
      .filter((b) => !b.closed)
      .flatMap((b) =>
        b.sheets.flatMap((ws, i) =>
          ws.hidden ? [] : [{ id: b.id + ':' + i, name: b.name + ' · ' + ws.name, book: b, i }],
        ),
      ),
  ]
  const strip = (
    <Tabs
      {...{ books, tabs, book, route, navigate, update, change, openDocument, lastTable }}
      pending={tasks.filter((t) => t.preview)}
      select={select}
      pendingId={opening?.sheet.id}
    />
  )
  const current = book ? choices.find((t) => t.book === book && t.i === route.index) : sheet
  const join =
    current && !current.source && choices.some((t) => !t.source && t !== current) ? (
      <Join key={'join-' + current.id} sheet={current} tabs={choices} {...{ output, perform }} />
    ) : null
  return (
    <div
      className="app"
      data-theme={darkMode ? 'dark' : 'light'}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (page === 'Compare CSVs') return fail('Drop the file on an empty table field.')
        if (sourceDrop.current) sourceDrop.current(e)
        else if (!busy) importFiles([...e.dataTransfer.files], page === 'Sources')
      }}
    >
      <aside>
        <Brand />
        <div className="pages">
          <div className="nav-label">Tables</div>
          {navItem('Workbook')}
          {navItem('Scratchpad')}
          {navItem('Closed sheets')}
          <div className="nav-label">Tools</div>
          {navItem('Drop duplicates', 'Drop Duplicates')}
          {navItem('Compare lists', 'Compare Lists')}
          {navItem('Compare CSVs')}
          <div className="nav-label">Workflows</div>
          {state.pins.filter((f) => state.catalog?.[f]?.name).map((f) => navItem(f, state.catalog[f].name))}
          {navItem('Custom Workflows')}
          <div className="nav-rule" />
          {navItem('Storage')}
          {navItem('About')}
          {navItem('Settings')}
        </div>
        <small>{offline ? 'Available offline' : 'Local workspace'}</small>
      </aside>
      <MakeList.Provider value={scratch.makeList}>
        <SelectionMain>
          <header>
            <h1>
              {workflow?.name || page}
              {workflow?.description && <span className="wf-description">{workflow.description}</span>}
            </h1>
            {workflow && <WorkflowActions file={page} {...{ state, update }} />}
            {background.map(
              (task, index) =>
                task.cancel &&
                !task.error && (
                  <span className="tools import-progress" key={task.id || 'compare' + index}>
                    {(!preview || task.preview !== preview) && (
                      <span title={task.file.name}>
                        {task.file.name} ·{' '}
                        {task.count ? task.count.toLocaleString() + ' rows' : task.status || 'Opening…'}
                      </span>
                    )}
                    <button aria-label={'Cancel import of ' + task.file.name} onClick={task.cancel}>
                      Cancel import
                    </button>
                  </span>
                ),
            )}
            {busy && (
              <>
                <span role="status">{busy}</span>
                <button onClick={stop}>Cancel job</button>
              </>
            )}
            {['Workbook', 'Sources'].includes(page) && (
              <label className="primary">
                {page === 'Sources' ? 'Add sources' : 'Open files'}
                <input
                  hidden
                  id="files"
                  type="file"
                  accept=".csv,.tsv,.xlsx,.ods"
                  multiple
                  disabled={!!busy}
                  onChange={(e) => {
                    importFiles([...e.target.files], page === 'Sources')
                    e.target.value = ''
                  }}
                />
              </label>
            )}
          </header>
          {error && !preview?.error && (
            <div role="alert">
              {error} <button onClick={() => fail('')}>Dismiss</button>
            </div>
          )}
          {page === 'Compare CSVs' && <CompareCSVs {...comparison} />}
          {page === 'Scratchpad' && <Scratchpad {...scratch} />}
          {page === 'Workbook' && (
            <>
              {book && !preview ? (
                <Viewer
                  key={active + ':' + attempt}
                  retry={() => {
                    releaseBook(active)
                    retryBook((n) => n + 1)
                  }}
                  keepBook={keepBook}
                  close={() => {
                    const next = books.find((b) => !b.closed && b.id !== active) || tabs[0]
                    update({
                      books: books.map((b) => (b.id === active ? { ...b, closed: true } : b)),
                      active: next?.id,
                    })
                    openDocument(next?.id, true)
                  }}
                  initial={fresh.current.get(active)}
                  dark={darkMode}
                  strip={strip}
                  join={join}
                  {...{ book, fail, update, add, perform, go, route, navigate, busy }}
                />
              ) : !sheet && !preview ? (
                <>
                  {(tabs.length > 0 || books.some((b) => !b.closed) || tasks.some((t) => t.preview)) && strip}
                  <section className="welcome">
                    <div className="symbol" aria-hidden="true">
                      ▦
                    </div>
                    <h3>Open a table</h3>
                    <p>
                      Drop XLSX, ODS, CSV or TSV files here, or choose files from your computer. Each file
                      opens in its own sheet.
                    </p>
                    <label className="primary" htmlFor="files">
                      Choose files
                    </label>
                    <small>Local storage · Your originals stay untouched</small>
                  </section>
                </>
              ) : (
                <>
                  <Toolbar
                    key={'toolbar-' + displayed.id}
                    progress={
                      preview && (
                        <Progress
                          preview={preview}
                          retry={() => {
                            remove(preview.sheet.id)
                            importFiles([preview.file], false)
                          }}
                          close={() => {
                            remove(preview.sheet.id)
                            fail('')
                          }}
                        />
                      )
                    }
                    sheet={displayed}
                    count={displayed.count}
                    total={loaded ? grid.total : null}
                    change={(patch) => change(active, patch)}
                  >
                    <Menu name="Actions">
                      <TableNumberActions
                        sheet={displayed}
                        total={grid?.total}
                        disabled={!!busy || !loaded}
                        mutate={mutate}
                      />
                      {Object.entries(state.catalog || {}).map(
                        ([file, w]) =>
                          w.setup?.action && (
                            <button
                              key={file}
                              disabled={!!busy}
                              onClick={() =>
                                perform('Preparing source', async () => {
                                  const before = await snapshot(sheet)
                                  const [first, second] = w.setup.roles
                                  update((current) => ({
                                    sheets: before === sheet ? current.sheets : [...current.sheets, before],
                                    bindings: {
                                      ...current.bindings,
                                      [file]: { [first]: before.id, [second]: '' },
                                    },
                                  }))
                                  navigate({ page: file, tab: 'Run' })
                                })
                              }
                            >
                              {w.setup.action}
                            </button>
                          ),
                      )}
                      {join}
                    </Menu>
                    {(!displayed.source || preview) &&
                      ['undo', 'redo'].map((a) => (
                        <button
                          key={a}
                          aria-label={a}
                          className="history-step"
                          title={shortcut[a]}
                          disabled={!available(a)}
                          onClick={() => mutate(a)}
                        >
                          {a === 'undo' ? <Undo2 size={16} /> : <Redo2 size={16} />}
                        </button>
                      ))}
                    <Menu name="Download">
                      {['csv', 'tsv', 'xlsx', 'ods'].map((ext) => (
                        <button
                          key={ext}
                          onClick={() =>
                            perform('Downloading', async () =>
                              job({
                                action: 'export',
                                format: ext,
                                sheet,
                                delimiter: ext === 'csv' ? ',' : '\t',
                                handle: await picker(
                                  sheet.name.replace(/\.(csv|tsv|xlsx|ods)$/i, '') + '.' + ext,
                                ),
                              }),
                            )
                          }
                        >
                          Download {ext.toUpperCase()}
                        </button>
                      ))}
                    </Menu>
                    <OptionsMenu>
                      {displayed.source ? (
                        <button
                          onClick={() => output(sheet.name + ' copy', { action: 'copy', inputs: [sheet] })}
                        >
                          Make editable copy
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            const name = prompt('Sheet name', sheet.name)?.trim()
                            if (name) change(active, { name })
                          }}
                        >
                          Rename
                        </button>
                      )}
                    </OptionsMenu>
                  </Toolbar>
                  {strip}
                  {preview || loaded ? (
                    <Grid
                      key={displayed.id}
                      sheet={displayed}
                      grid={preview?.grid ?? grid}
                      {...{ change, mutate, fail }}
                    />
                  ) : (
                    <div className="grid">
                      <p>Requesting rows…</p>
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {['Sources', 'Closed sheets'].includes(page) && (
            <section>
              {page === 'Sources' && <p>Reusable, read-only tables. Opening a source does not copy it.</p>}
              {page === 'Closed sheets' &&
                books
                  .filter((b) => b.closed)
                  .map((b) => (
                    <div className="line" key={b.id}>
                      {b.name}
                      <button
                        onClick={() => {
                          update({
                            books: books.map((t) => (t === b ? { ...b, closed: false } : t)),
                            active: b.id,
                          })
                          go('Workbook')
                        }}
                      >
                        Reopen workbook
                      </button>
                      <button
                        disabled={!!busy}
                        onClick={() =>
                          perform('Removing workbook', async () => {
                            if (
                              !confirm(
                                'Delete this local workbook and its edit history? Independent snapshots will remain.',
                              )
                            )
                              return
                            const next = {
                              ...ref.current,
                              books: ref.current.books.filter((t) => t.id !== b.id),
                            }
                            await save(next, ref.current)
                            ref.current = next
                            set(next)
                            const root = await navigator.storage.getDirectory()
                            await (
                              await root.getDirectoryHandle('tables')
                            ).removeEntry(b.id, { recursive: true })
                          })
                        }
                      >
                        Delete
                      </button>
                    </div>
                  ))}
              {sheets
                .filter((s) => (page === 'Sources' ? s.source : s.closed && !s.source))
                .map((s) => (
                  <div className="line" key={s.id}>
                    {s.name} · {s.count} rows <button onClick={() => activate(s.id)}>Open in Viewer</button>
                    <button
                      disabled={!!busy}
                      onClick={() =>
                        perform('Removing', async () => {
                          const users = linkedRoles(ref.current, s.id)
                          if (
                            !confirm(
                              'Permanently delete this table?' +
                                (users.length ? ' Used by ' + users.map((l) => l.label).join(', ') : ''),
                            )
                          )
                            return
                          const next = {
                            ...ref.current,
                            sheets: ref.current.sheets.filter((t) => t.id !== s.id),
                          }
                          if (next.active === s.id) next.active = undefined
                          await save(next, ref.current)
                          ref.current = next
                          set(next)
                          forgetSheet(s.id)
                          await job({ action: 'remove', sheet: s })
                        })
                      }
                    >
                      Delete
                    </button>
                  </div>
                ))}
            </section>
          )}
          <React.Activity mode={page === 'Scratchpad' ? 'hidden' : 'visible'}>
            {formPage === 'Compare lists' && <CompareLists />}
            {formPage === 'Drop duplicates' && <DropDuplicates />}
            {(state.catalog?.[formPage] || ['Custom Workflows', 'History'].includes(formPage)) && (
              <Workflows
                key={formPage}
                {...{
                  state,
                  update,
                  perform,
                  add,
                  page: formPage,
                  saveRun,
                  saveWorkflowTable,
                  status,
                  go,
                  route: formRoute,
                  navigate,
                  fail,
                  busy: busy || sourceTasks.size > 0 || (formPage === 'Custom Workflows' && workflowImports),
                  uploadBusy: !!busy,
                  importFiles,
                  sourceDrop,
                  sourceTasks,
                }}
              />
            )}
          </React.Activity>
          {page === 'About' && <About go={go} />}
          {page === 'Settings' && (
            <section>
              <h3>Workflow data</h3>
              <div className="line">
                <button onClick={() => go('History')}>View history</button>
                <button disabled={!!busy || importing || !state.runs.length} onClick={deleteHistory}>
                  Delete history
                </button>
                <button onClick={() => go('Sources')}>Manage sources</button>
              </div>
              <PinSettings {...{ state, update, busy, tasks }} />
              <h3>Appearance</h3>
              <label className="theme">
                Dark mode
                <input
                  type="checkbox"
                  role="switch"
                  checked={darkMode}
                  onChange={(e) => update({ darkMode: e.target.checked })}
                />
              </label>
              {state.darkMode == null ? (
                <p>Following browser preference</p>
              ) : (
                <button onClick={() => update({ darkMode: null })}>Use browser preference</button>
              )}
            </section>
          )}
          {page === 'Storage' && (
            <section>
              <h3>Browser storage</h3>
              <p>
                {Math.round(storage.usage / 1e6)} MB used of approximately {Math.round(storage.quota / 1e6)}{' '}
                MB. {storage.p ? 'Persistence granted.' : 'Storage may be evicted.'}
              </p>
              <p>
                Your workspace is stored locally in this browser on this device. Your browser and device
                determine how much storage is available. Clearing site data or switching browser profiles can
                make your workspace unavailable. Save backups regularly to protect your work.
              </p>
              <button
                disabled={!!busy || importing}
                onClick={() =>
                  perform('Backing up', async () => {
                    const handle = await picker('workspace.stb')
                    await exclusive(async () => (await import('./backup.js')).backup(handle, await read()))
                  })
                }
              >
                Save backup
              </button>
              <label className="primary">
                Restore
                <input
                  hidden
                  type="file"
                  accept=".stb"
                  disabled={!!busy || importing}
                  onChange={(e) => {
                    const file = e.target.files[0]
                    if (file && confirm('Replace this workspace with a trusted backup?'))
                      perform('Restoring', async () => {
                        await onlyTab(async () => {
                          const next = await (await import('./backup.js')).restore(file)
                          await save(next)
                          history.replaceState(null, '', location.pathname)
                          location.reload()
                        })
                      })
                  }}
                />
              </label>
              <button
                disabled={!!busy || importing}
                onClick={() =>
                  perform('Clearing', async () => {
                    if (confirm('Remove all local DartTables workbooks, tables, workflows and history?')) {
                      await onlyTab(async () => {
                        await save(empty)
                        await (await navigator.storage.getDirectory())
                          .removeEntry('tables', { recursive: true })
                          .catch((e) => {
                            if (e.name !== 'NotFoundError') throw e
                          })
                        history.replaceState(null, '', location.pathname)
                        location.reload()
                      })
                    }
                  })
                }
              >
                Clear local data
              </button>
            </section>
          )}
        </SelectionMain>
      </MakeList.Provider>
    </div>
  )
}
function Join({ sheet, tabs, output, perform }) {
  const [id, right] = useState(''),
    [a, A] = useState(0),
    [b, B] = useState(0),
    [kind, set] = useState('inner')
  const others = tabs.filter((s) => !s.source && s.id !== sheet.id),
    second = others.find((s) => s.id === id) || others[0]
  const [expanded, expand] = useState(false)
  const [labels, setLabels] = useState({})
  const [error, setError] = useState('')
  useEffect(() => {
    if (!expanded) return
    let live = true
    setError('')
    setLabels({})
    const workers = []
    for (const t of [sheet, second])
      if (t.book) {
        const api = client()
        workers.push(api)
        api
          .request('open', t.book)
          .then(() =>
            api.request('query', {
              i: t.i,
              view: { header: t.book.views?.[t.i]?.header, columnOrder: t.book.views?.[t.i]?.columnOrder },
            }),
          )
          .then((res) => {
            if (live) setLabels((prev) => ({ ...prev, [t.id]: res.labels }))
          })
          .catch((e) => {
            if (live) setError(e.message)
          })
          .finally(() => api.close())
      }
    return () => {
      live = false
      workers.forEach((api) => api.close())
    }
  }, [expanded, sheet.book, second.book, second.id])
  const columns = (t) => t.columns || labels[t.id] || []
  const select = (s, i, f) => (
    <select value={i} onChange={(e) => f(+e.target.value)}>
      {columns(s).map((c, j) => (
        <option key={j} value={j}>
          {c}
        </option>
      ))}
    </select>
  )
  return (
    <details onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>Join or compare sheets</summary>
      <div className="tools">
        {select(sheet, a, A)} with{' '}
        <select
          value={second.id}
          onChange={(e) => {
            right(e.target.value)
            B(0)
          }}
        >
          {others.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        {select(second, b, B)}
        <select value={kind} onChange={(e) => set(e.target.value)}>
          {['inner', 'left', 'full', 'compare'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        {error && <small role="alert">{error}</small>}
        <button
          disabled={!columns(sheet)[a] || !columns(second)[b]}
          onClick={() =>
            perform('Counting matches', async () => {
              const temporary = [],
                inputs = []
              try {
                for (const t of [sheet, second]) {
                  if (!t.book) {
                    inputs.push(t)
                    continue
                  }
                  const api = client()
                  try {
                    await api.request('open', t.book)
                    const { rows, stale } = await api.request('projection', {
                      i: t.i,
                      view: t.book.views?.[t.i],
                    })
                    if (stale && !confirm('Cached formula results may be stale or missing. Continue?')) return
                    const id = crypto.randomUUID()
                    temporary.push(id)
                    inputs.push({ ...(await job({ action: 'import', target: id, rows })), id, name: t.name })
                  } finally {
                    api.close()
                  }
                }
                const args = { inputs, a, b, kind },
                  count = await job({ ...args, action: 'preview' })
                if (
                  confirm(
                    count.toLocaleString() +
                      ' output rows using all rows in both sheets. Repeated keys can multiply results. Continue?',
                  )
                )
                  await output(kind, { ...args, action: 'join' })
              } finally {
                for (const id of temporary) await job({ action: 'remove', sheet: { id } })
              }
            })
          }
        >
          Preview
        </button>
      </div>
    </details>
  )
}
applyTheme(browserTheme.matches)
const root = createRoot(document.querySelector('#root'))
if (!navigator.locks || !navigator.storage?.getDirectory)
  root.render(<p>Open DartTables on HTTPS or localhost in a desktop browser with local file storage.</p>)
else
  navigator.locks
    .request('workspace', { mode: 'shared' }, async () => {
      await workspaceGate(async () => {
        const initial = (await read(await alone())) || empty
        applyTheme(initial.darkMode ?? browserTheme.matches)
        const next = retireComparison(initial)
        Object.assign(next, pinState(next))
        await save(next, initial)
        root.render(<App initial={next} />)
      })
      await new Promise((resolve) => addEventListener('pagehide', resolve, { once: true }))
    })
    .catch((e) => root.render(<p>{e.message}</p>))
addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
