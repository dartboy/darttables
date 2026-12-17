import React from 'react'
import {
  ClipboardList,
  Archive,
  Boxes,
  CopyMinus,
  FileSpreadsheet,
  GitCompareArrows,
  Layers,
  ListChecks,
  Package,
  Search,
  Settings,
  Shirt,
  Sparkles,
  Table2,
  Workflow,
  HardDrive,
  Info,
} from 'lucide-react'
import { Menu } from './Toolbar.jsx'

const icons = {
  Archive,
  Boxes,
  CopyMinus,
  FileSpreadsheet,
  GitCompareArrows,
  Layers,
  ListChecks,
  Package,
  Search,
  Settings,
  Shirt,
  Sparkles,
  Table2,
  Workflow,
}
const pages = {
  Workbook: Table2,
  Scratchpad: ClipboardList,
  'Closed sheets': Archive,
  'Compare CSVs': FileSpreadsheet,
  'Compare lists': GitCompareArrows,
  'Drop duplicates': CopyMinus,
  'Custom Workflows': Boxes,
  Storage: HardDrive,
  About: Info,
  Settings,
}
export function sidebarIcon(name, choice) {
  if (Object.hasOwn(pages, name)) return pages[name]
  return Object.hasOwn(icons, choice) ? icons[choice] : Workflow
}
export function IconPicker({ file, name, state, update }) {
  const current = sidebarIcon(null, state.workflowIcons?.[file])
  return (
    <Menu name="Icon" icon={current}>
      <div className="icon-options" role="group" aria-label={'Icon for ' + name}>
        {Object.entries(icons).map(([key, Icon]) => (
          <button
            key={key}
            title={key}
            aria-label={key}
            aria-pressed={current === Icon}
            onClick={() => update({ workflowIcons: { ...state.workflowIcons, [file]: key } })}
          >
            <Icon size={18} />
          </button>
        ))}
      </div>
    </Menu>
  )
}
