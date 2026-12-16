import { useLayoutEffect } from 'react'

export const shortcut = { undo: 'Undo (⌘Z / Ctrl+Z)', redo: 'Redo (⌘Y / Ctrl+Y or ⌘⇧Z / Ctrl+Shift+Z)' }
export function useEditHistory(enabled, run) {
  useLayoutEffect(() => {
    if (!enabled) return
    function handle(event) {
      if (event.defaultPrevented || event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey))
        return
      if (
        event.target.isContentEditable ||
        event.target.closest?.('input,textarea,select,[role=dialog],dialog')
      )
        return
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      event.preventDefault()
      run(key === 'y' || event.shiftKey ? 'redo' : 'undo')
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [enabled, run])
}
