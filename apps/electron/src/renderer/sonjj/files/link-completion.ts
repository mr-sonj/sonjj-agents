/** `[[` offers the files of the workspace. */

import { autocompletion, type Completion } from '@codemirror/autocomplete'
import { EditorView } from '@codemirror/view'
import type { FilesApi } from './api'

export function linkCompletion(api: FilesApi) {
  return [
    autocompletion({
      icons: false,
      tooltipClass: () => 'shadow-modal-small',
      override: [async context => {
        const typed = context.matchBefore(/\[\[[^[\]\n|#]*/)
        if (!typed) return null
        const files = await api('search', { query: typed.text.slice(2) }).catch(() => [])
        return {
          from: typed.from + 2,
          // The server has picked and sorted them
          filter: false,
          options: files.filter(file => file.link !== null).map((file): Completion => ({
            label: file.name.replace(/\.md$/i, ''),
            detail: file.folder,
            apply: (view, _completion, from, to) => {
              const closed = view.state.sliceDoc(to, to + 2) === ']]'
              view.dispatch({
                changes: { from, to, insert: closed ? file.link! : `${file.link}]]` },
                selection: { anchor: from + file.link!.length + 2 },
                userEvent: 'input.complete',
              })
            },
          })),
        }
      }],
    }),
    EditorView.theme({
      '.cm-tooltip.cm-tooltip-autocomplete': { backgroundColor: 'var(--background)', border: '1px solid color-mix(in oklab, var(--foreground) 12%, transparent)', borderRadius: '8px', overflow: 'hidden' },
      '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-sans)', fontSize: '13px', maxHeight: '260px' },
      '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '4px 10px' },
      '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'color-mix(in oklab, var(--accent) 18%, transparent)', color: 'var(--foreground)' },
      '.cm-completionDetail': { color: 'var(--text-tertiary)', fontStyle: 'normal', marginLeft: '10px' },
    }),
  ]
}
