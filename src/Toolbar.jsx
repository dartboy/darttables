import { hasFilters } from './filters.js'
import React, { useId, useRef } from 'react'
import { ChevronDown, Download, Menu as MenuIcon, WandSparkles } from 'lucide-react'
import { FilterTools } from './Filters.jsx'

export function Menu({
  name,
  children,
  iconOnly = name === 'Download',
  icon: Icon = name === 'Download' ? Download : WandSparkles,
}) {
  const id = useId()
  const trigger = useRef()
  return (
    <>
      <button
        ref={trigger}
        className={iconOnly ? 'menu-trigger icon-menu' : 'menu-trigger'}
        popoverTarget={id}
        aria-label={iconOnly ? name : undefined}
        title={iconOnly ? name : undefined}
      >
        <Icon size={16} />
        {!iconOnly && name}
        {!iconOnly && <ChevronDown size={14} />}
      </button>
      <div
        popover="auto"
        id={id}
        className="command-panel"
        onBeforeToggle={(e) => {
          if (e.newState !== 'open') return
          const rect = trigger.current.getBoundingClientRect()
          const panel = e.currentTarget
          const right = Math.max(8, Math.min(innerWidth - rect.right, innerWidth - 250))
          panel.style.right = right + 'px'
          panel.style.maxWidth = Math.min(420, innerWidth - right - 8) + 'px'
          panel.style.top = Math.min(rect.bottom + 4, innerHeight / 2) + 'px'
        }}
        onClick={(e) => {
          if (e.target.closest('button')) e.currentTarget.hidePopover()
        }}
      >
        {children}
      </div>
    </>
  )
}

export function OptionsMenu({ name = 'Table options', children }) {
  return (
    <Menu name={name} icon={MenuIcon} iconOnly>
      {children}
    </Menu>
  )
}

export function Toolbar({ sheet, count, total, change, children, progress }) {
  const filtered = hasFilters(sheet)
  return (
    <div className="tools viewer-tools">
      {progress || (
        <span className="row-count" aria-live="polite">
          {total == null
            ? 'Loading…'
            : (filtered ? total.toLocaleString() + ' of ' : '') +
              count.toLocaleString() +
              (count === 1 ? ' row' : ' rows')}
        </span>
      )}
      <input
        disabled={!!progress}
        type="search"
        aria-label="Filter rows"
        placeholder="Filter rows"
        value={sheet.filter || ''}
        onChange={(e) => change({ filter: e.target.value, offset: 0 })}
      />
      <FilterTools disabled={!!progress} sheet={sheet} change={change} />
      <div className="viewer-commands" inert={!!progress}>
        {children}
      </div>
    </div>
  )
}
