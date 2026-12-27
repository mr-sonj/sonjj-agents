/** Parts of a text that can be folded away: below a heading, lists, blocks of code. */

import { codeFolding, foldGutter, foldKeymap } from '@codemirror/language'
import { EditorView, keymap } from '@codemirror/view'

function marker(isOpen: boolean) {
  const mark = document.createElement('span')
  mark.className = isOpen ? 'cm-fold-open' : 'cm-fold-closed'
  mark.textContent = '›'
  return mark
}

export const folding = [
  codeFolding({ placeholderText: '…' }),
  foldGutter({ markerDOM: marker }),
  keymap.of(foldKeymap),
  EditorView.theme({
    '.cm-foldGutter': { width: '16px' },
    '.cm-foldGutter .cm-gutterElement': { cursor: 'pointer', textAlign: 'center', userSelect: 'none' },
    '.cm-fold-open, .cm-fold-closed': { display: 'inline-block', color: 'var(--text-tertiary)' },
    '.cm-fold-open': { transform: 'rotate(90deg)', opacity: '0.35' },
    '.cm-gutterElement:hover .cm-fold-open': { opacity: '1' },
    '.cm-foldPlaceholder': { backgroundColor: 'color-mix(in oklab, var(--foreground) 7%, transparent)', border: 'none', borderRadius: '4px', padding: '0 6px', margin: '0 4px', color: 'var(--text-tertiary)' },
  }),
]
