/** What a link leads to, shown while the mouse rests on it. */

import * as React from 'react'
import { EditorView, hoverTooltip } from '@codemirror/view'
import { createRoot } from 'react-dom/client'
import { InEditor, LinkedNote, useLinkedNote, type Notes } from './NoteBody'
import { isMarkdown } from './paths'
import { linkedAt, type LinkedTo } from './wiki-links'

const HOVER_MS = 500

function Preview({ link, path, notes }: { link: LinkedTo; path: string; notes: Notes }) {
  const found = useLinkedNote(link, path, notes.store, link.byPath)
  return <LinkedNote found={found} name={link.target || link.heading} notes={notes} />
}

export function linkPreview(notes: Notes, path: () => string) {
  return [
    hoverTooltip(async (view, at) => {
      const line = view.state.doc.lineAt(at)
      const link = linkedAt(line.text, at - line.from)
      if (!link) return null
      // Nothing for a link that leads nowhere, or to something that is no note
      const file = link.target ? await notes.store.api('resolveLink', { from: path(), target: link.target, byPath: link.byPath }).catch(() => null) : path()
      if (!file || !isMarkdown(file)) return null
      return {
        pos: line.from + link.from,
        end: line.from + link.to,
        above: true,
        create: () => {
          const dom = document.createElement('div')
          dom.className = 'cm-link-preview shadow-modal-small'
          const root = createRoot(dom)
          root.render(<InEditor notes={notes}><Preview link={link} path={path()} notes={notes} /></InEditor>)
          return { dom, destroy: () => { setTimeout(() => root.unmount()) } }
        },
      }
    }, { hoverTime: HOVER_MS, hideOnChange: true }),
    EditorView.theme({
      // CodeMirror puts what is hovered in a box of its own, and makes that one lower where there is little room: the preview is the
      // box one sees, and shrinks and scrolls with it
      '.cm-tooltip.cm-tooltip-hover': { display: 'flex', flexDirection: 'column', border: 'none', backgroundColor: 'transparent' },
      '.cm-tooltip-hover > .cm-link-preview': { boxSizing: 'border-box', minHeight: '0', width: '420px', maxWidth: '90vw', maxHeight: '320px', overflowY: 'auto', padding: '10px 14px', backgroundColor: 'var(--background)', border: '1px solid color-mix(in oklab, var(--foreground) 12%, transparent)', borderRadius: '8px', fontFamily: 'var(--font-sans)', fontSize: '13px', whiteSpace: 'normal' },
    }),
  ]
}
