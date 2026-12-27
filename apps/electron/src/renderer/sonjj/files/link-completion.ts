/** `[[` offers the files of the workspace, `[[note#` the headings of that note. */

import { autocompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import type { EditorState, TransactionSpec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { FilesApi } from './api'
import { headingsOf } from './headings'

/** In the order of the note. */
export const headingOptions = (text: string): Completion[] => headingsOf(text).map(({ title, level }, i) => ({
  // What would end the link, or start another part of it, is left out: headings are found without it
  label: title.replace(/[[\]|#^]+/g, ' ').replace(/\s+/g, ' ').trim(),
  detail: `H${level}`,
  sortText: String(i).padStart(6, '0'),
}))

async function completeHeading(context: CompletionContext, api: FilesApi, path: () => string): Promise<CompletionResult | null> {
  const typed = context.matchBefore(/\[\[[^[\]\n|#]*#[^[\]\n|]*/)
  if (!typed) return null
  const target = typed.text.slice(2, typed.text.indexOf('#')).trim()
  const textOf = async () => {
    if (!target) return context.state.doc.toString()
    const found = await api('resolveLink', { from: path(), target })
    const content = found && await api('read', { path: found })
    return content && 'text' in content ? content.text : ''
  }
  const text = await textOf().catch(() => '')
  return {
    from: typed.from + typed.text.lastIndexOf('#') + 1,
    validFor: /^[^[\]\n|#]*$/,
    options: headingOptions(text).map(option => ({ ...option, apply: insertLink(option.label) })),
  }
}

/** Put in the rest of the link, and go on after it. What the link says after that, `#heading` or `|shown text`, stays. */
export function completeLink(state: EditorState, link: string, from: number, to: number): TransactionSpec {
  const after = state.sliceDoc(to, state.doc.lineAt(to).to)
  // In a table the bar is written \|
  const [, old, rest] = /^((?:(?!\\?\||#)[^[\]])*)([^[\]]*)\]\]/.exec(after) ?? []
  return {
    changes: old === undefined ? { from, to, insert: `${link}]]` } : { from, to: to + old.length, insert: link },
    selection: { anchor: from + link.length + (rest?.length ?? 0) + 2 },
    userEvent: 'input.complete',
  }
}

const insertLink = (link: string) => (view: EditorView, _completion: Completion, from: number, to: number) =>
  view.dispatch(completeLink(view.state, link, from, to))

/** `path`: of the note being written */
export function linkCompletion(api: FilesApi, path: () => string) {
  return [
    autocompletion({
      icons: false,
      tooltipClass: () => 'shadow-modal-small',
      override: [context => completeHeading(context, api, path), async context => {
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
            apply: insertLink(file.link!),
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
