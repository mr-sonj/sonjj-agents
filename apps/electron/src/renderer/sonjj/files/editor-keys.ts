/** Shortcuts of the app that mean something else in the text editor: ⇧Tab and ⌘[ ⌘] change the indent there. */
export function isEditorKey(event: Pick<KeyboardEvent, 'target' | 'code' | 'shiftKey' | 'altKey' | 'metaKey' | 'ctrlKey'>): boolean {
  if (event.altKey || !(event.target as Element | null)?.closest?.('.cm-editor')) return false
  const mod = event.metaKey || event.ctrlKey
  return event.code === 'Tab' ? event.shiftKey && !mod : mod && !event.shiftKey && (event.code === 'BracketLeft' || event.code === 'BracketRight')
}
