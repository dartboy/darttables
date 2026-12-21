import { moved } from '../columns.js'
import { useReorder } from '../useReorder.js'
import React, { useLayoutEffect, useRef } from 'react'
import { Layers, X } from 'lucide-react'

function Stack({ name, title, open }) {
  return (
    <button className="tab-stack" aria-label={name} title={title} onClick={open}>
      <Layers size={17} />
    </button>
  )
}

function Tab({ active, title, children, open, close, label, drag }) {
  return (
    <span {...drag} className="sheet-tab" data-active={active}>
      <button aria-pressed={active} title={title} onClick={open}>
        {children}
      </button>
      {close && (
        <button className="tab-close" title={label} aria-label={label + ' ' + title} onClick={close}>
          <X size={14} />
        </button>
      )}
    </span>
  )
}

export default function Tabs({
  books,
  tabs,
  book,
  route,
  navigate,
  update,
  change,
  openDocument,
  lastTable,
  pending,
  pendingId,
  select,
}) {
  const openBooks = books.filter((b) => !b.closed).reverse()
  const table = tabs.find((t) => t.id === lastTable) || tabs[0]
  function closeBook() {
    if (!confirm('Close spreadsheet “' + book.name + '”? All worksheets in this spreadsheet will be closed.'))
      return
    const i = openBooks.indexOf(book)
    const next = openBooks[i - 1] || openBooks[i + 1] || table
    update({ books: books.map((b) => (b === book ? { ...b, closed: true } : b)), active: next?.id })
    openDocument(next?.id, true)
  }
  function closeTable(s, i) {
    change(s.id, { closed: true })
    if (s.id !== route.active) return
    const next = tabs[i - 1] || tabs[i + 1] || openBooks.at(-1)
    if (!next) update({ active: undefined })
    openDocument(next?.id, true)
  }
  const reorder = useReorder((from, to) => {
    update(({ sheets }) => {
      const ordered = moved(
        sheets.filter((s) => !s.closed),
        from,
        to,
      )
      let index = 0
      return { sheets: sheets.map((s) => (s.closed ? s : ordered[index++])) }
    })
  })
  const nav = useRef()
  const activePosition = tabs.findIndex((t) => t.id === route.active)
  useLayoutEffect(() => {
    const el = nav.current.querySelector('[data-active=true]')
    if (!el) return
    const strip = nav.current
    const reveal = () => {
      const tab = el.getBoundingClientRect()
      const bounds = strip.getBoundingClientRect()
      if (tab.left < bounds.left) strip.scrollLeft += tab.left - bounds.left - 1
      else if (tab.right > bounds.right) strip.scrollLeft += tab.right - bounds.right + 1
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [route, activePosition, tabs.length, openBooks.length, pendingId])
  return (
    <nav className="sheet-tabs" ref={nav} aria-label="Open tables">
      {openBooks.map((b) =>
        b !== book ? (
          <Stack key={b.id} name={b.name} title={'Expand ' + b.name} open={() => openDocument(b.id)} />
        ) : (
          b.sheets.map(
            (s, index) =>
              !s.hidden && (
                <Tab
                  key={b.id + ':' + index}
                  active={!pendingId && route.index === index}
                  title={b.name + ' · ' + s.name}
                  open={() => navigate({ page: 'Workbook', active: b.id, index })}
                  close={index === b.first ? closeBook : undefined}
                  label="Close workbook"
                >
                  {index === b.first && (
                    <>
                      <span className="book-label">{b.name}</span> ·{' '}
                    </>
                  )}
                  {s.name}
                </Tab>
              ),
          )
        ),
      )}
      {book && table ? (
        <Stack name="Tables" title={'Expand tables · ' + table.name} open={() => openDocument(table.id)} />
      ) : (
        tabs.map((s, i) => (
          <Tab
            key={s.id}
            drag={reorder(i)}
            active={!pendingId && s.id === route.active}
            title={s.name}
            open={() => openDocument(s.id)}
            close={() => closeTable(s, i)}
            label="Close sheet"
          >
            {s.name}
          </Tab>
        ))
      )}
      {pending.map((task) => (
        <Tab key={task.id} title={task.file.name} active={task.id === pendingId} open={() => select(task.id)}>
          {task.file.name}
          {task.error ? ' · Failed' : ' · Loading'}
        </Tab>
      ))}
    </nav>
  )
}
