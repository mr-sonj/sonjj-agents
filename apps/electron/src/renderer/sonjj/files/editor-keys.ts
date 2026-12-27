/** On the editor of a note, which has keys that code has not */
export const NOTE_CLASS = 'sonjj-note'

const INDENT = new Set(['BracketLeft', 'BracketRight'])
const NOTE_KEYS = new Set(['b', 'i', 'k'])

/** Shortcuts of the app that mean something else in the text editor: indenting, finding, and in a note bold, italic and link. */
export function isEditorKey(event: Pick<KeyboardEvent, 'target' | 'code' | 'key' | 'shiftKey' | 'altKey' | 'metaKey' | 'ctrlKey'>): boolean {
  const editor = (event.target as Element | null)?.closest?.('.cm-editor')
  if (!editor || event.altKey) return false
  const mod = event.metaKey || event.ctrlKey
  if (event.code === 'Tab') return event.shiftKey && !mod
  if (!mod) return false
  const key = event.key.toLowerCase()
  if (key === 'g') return true
  if (event.shiftKey) return false
  return INDENT.has(event.code) || key === 'f' || (NOTE_KEYS.has(key) && editor.classList.contains(NOTE_CLASS))
}
