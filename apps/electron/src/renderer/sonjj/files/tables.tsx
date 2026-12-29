/** Tables in the editor: drawn as the app draws them everywhere, until the cursor goes into one. */

import * as React from 'react'
import { syntaxTree } from '@codemirror/language'
import { StateField, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { Markdown, NoFileCode } from '@craft-agent/ui'
import { asMarkdown } from './NoteBody'
import { ReactWidget, reactWidgetTheme } from './react-widget'
import { cellStart, shownTables } from './table-places'

class Table extends ReactWidget {
  constructor(private readonly source: string, private readonly follow: (url: string) => void) { super() }

  override eq(other: Table) { return other.source === this.source }
  override get estimatedHeight() { return this.source.split('\n').length * 38 }

  protected draw(view: EditorView, dom: HTMLElement) {
    const edit = (event: React.MouseEvent) => {
      const target = event.target as Element
      // Text picked to be copied is not a wish to edit
      if (target.closest('a, button') || !window.getSelection()?.isCollapsed) return
      const row = target.closest('tr')
      const first = view.state.doc.lineAt(view.posAtDOM(dom)).number
      // The line under the names is no row
      const index = row ? Array.from(dom.querySelectorAll('tr')).indexOf(row) : 0
      const line = view.state.doc.line(Math.min(first + (index > 0 ? index + 1 : 0), view.state.doc.lines))
      const cell = target.closest<HTMLTableCellElement>('td, th')?.cellIndex ?? 0
      view.dispatch({ selection: { anchor: line.from + cellStart(line.text, cell) } })
      view.focus()
    }
    return (
      <div onClick={edit} className="cursor-text select-text font-sans text-sm">
        <NoFileCode><Markdown mode="minimal" onUrlClick={this.follow} onFileClick={url => this.follow(url)}>{asMarkdown(this.source)}</Markdown></NoFileCode>
      </div>
    )
  }
}

export function tables(follow: (url: string) => void) {
  const draw = (state: EditorState): DecorationSet => Decoration.set(shownTables(state).map(({ from, to }): Range<Decoration> =>
    Decoration.replace({ widget: new Table(state.doc.sliceString(from, to), follow), block: true }).range(from, to)))
  return [
    StateField.define<DecorationSet>({
      create: draw,
      update: (shown, transaction) =>
        transaction.docChanged || transaction.selection || syntaxTree(transaction.startState) !== syntaxTree(transaction.state) ? draw(transaction.state) : shown,
      provide: field => EditorView.decorations.from(field),
    }),
    reactWidgetTheme,
  ]
}
