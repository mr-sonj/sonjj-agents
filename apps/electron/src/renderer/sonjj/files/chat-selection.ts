/** A button at the selected text that hands it to the chat. */

import { StateField, type EditorState } from '@codemirror/state'
import { EditorView, showTooltip, type Tooltip } from '@codemirror/view'

/** Longer than this, the lines are enough */
const MAX_QUOTE = 300

/** Which part of the file is selected: its lines, and the words when they are only a part of one. */
export function selectedPart(state: EditorState): string | null {
  const { from, to, empty } = state.selection.main
  if (empty) return null
  const first = state.doc.lineAt(from)
  const last = state.doc.lineAt(to)
  if (first.number === last.number) {
    const text = state.sliceDoc(from, to).trim()
    return text && text !== first.text.trim() && text.length <= MAX_QUOTE ? `L${first.number} "${text}"` : `L${first.number}`
  }
  // Up to the start of a line: nothing of that line is selected
  const end = to === last.from ? last.number - 1 : last.number
  return end === first.number ? `L${end}` : `L${first.number}-L${end}`
}

export function chatSelection(label: () => string, addToChat: (part: string) => void) {
  const tooltip = (state: EditorState): Tooltip | null => {
    if (state.selection.main.empty) return null
    return {
      pos: state.selection.main.head,
      above: true,
      create: view => {
        const dom = document.createElement('div')
        dom.className = 'cm-to-chat shadow-modal-small'
        const button = dom.appendChild(document.createElement('button'))
        button.type = 'button'
        button.textContent = label()
        // The text stays selected
        button.onmousedown = event => event.preventDefault()
        button.onclick = () => {
          const part = selectedPart(view.state)
          if (part) addToChat(part)
        }
        return { dom }
      },
    }
  }
  return [
    StateField.define<Tooltip | null>({
      create: tooltip,
      update: (shown, transaction) => transaction.docChanged || transaction.selection ? tooltip(transaction.state) : shown,
      provide: field => showTooltip.from(field),
    }),
    EditorView.theme({
      '.cm-tooltip.cm-to-chat': { backgroundColor: 'var(--background)', border: '1px solid color-mix(in oklab, var(--foreground) 12%, transparent)', borderRadius: '8px', overflow: 'hidden' },
      '.cm-to-chat button': { padding: '3px 10px', fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--foreground)', cursor: 'pointer' },
      '.cm-to-chat button:hover': { backgroundColor: 'color-mix(in oklab, var(--foreground) 7%, transparent)' },
      '&:not(.cm-focused) .cm-to-chat': { display: 'none' },
    }),
  ]
}
