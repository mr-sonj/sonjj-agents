/** Diagrams, formulas and other notes in the editor: drawn, until the cursor goes into one. */

import * as React from 'react'
import { syntaxTree } from '@codemirror/language'
import { StateField, type EditorState } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { Markdown } from '@craft-agent/ui'
import { blocksOf, type Block } from './block-places'
import { embedOf } from './embeds'
import { EmbeddedNote, InEditor, type Notes } from './NoteBody'
import { useSelected } from './use-files'
import { ReactWidget, reactWidgetTheme } from './react-widget'

/** The note may get another name while its text, and so the widget, stays the same. */
function Embed({ source, path, notes, onEdit }: { source: string; path: () => string; notes: Notes; onEdit: () => void }) {
  return <EmbeddedNote link={embedOf(source)!} from={useSelected(notes.store, path)} notes={notes} onEdit={onEdit} />
}

class Drawn extends ReactWidget {
  constructor(private readonly block: Block, private readonly notes: Notes, private readonly path: () => string) { super() }

  override eq(other: Drawn) { return other.block.source === this.block.source && other.notes === this.notes }
  override get estimatedHeight() { return this.block.kind === 'math' ? 60 : 200 }

  protected draw(view: EditorView, dom: HTMLElement) {
    const { kind, source } = this.block
    const edit = () => {
      const line = view.state.doc.lineAt(view.posAtDOM(dom))
      // Into what is written, not at the marks around it
      const isWithin = kind !== 'embed' && source.includes('\n')
      view.dispatch({ selection: { anchor: isWithin ? line.to + 1 : line.to } })
      view.focus()
    }
    if (kind === 'embed') return <InEditor notes={this.notes}><Embed source={source} path={this.path} notes={this.notes} onEdit={edit} /></InEditor>
    const onClick = (event: React.MouseEvent) => {
      if (!(event.target as Element).closest('a, button') && window.getSelection()?.isCollapsed) edit()
    }
    // On lines of their own, for the formula to be set as one
    const text = kind === 'math' ? `$$\n${source.trim().slice(2, -2).trim()}\n$$` : source
    return (
      <InEditor notes={this.notes}>
        <div onClick={onClick} className="cursor-text font-sans text-sm"><Markdown mode="minimal" hideFirstMermaidExpand={false}>{text}</Markdown></div>
      </InEditor>
    )
  }
}

/** `path`: of the note */
export function blocks(notes: Notes, path: () => string) {
  interface Shown { all: Block[]; drawn: DecorationSet }
  const draw = (state: EditorState, all: Block[]): Shown => {
    const { main } = state.selection
    return {
      all,
      // As with tables: a selection that reaches out of one leaves it drawn
      drawn: Decoration.set(all.filter(({ from, to }) => main.from < from || main.to > to).map(block =>
        Decoration.replace({ widget: new Drawn(block, notes, path), block: true }).range(block.from, block.to))),
    }
  }
  return [
    StateField.define<Shown>({
      create: state => draw(state, blocksOf(state)),
      update: (shown, transaction) => {
        if (transaction.docChanged || syntaxTree(transaction.startState) !== syntaxTree(transaction.state)) return draw(transaction.state, blocksOf(transaction.state))
        return transaction.selection && shown.all.length > 0 ? draw(transaction.state, shown.all) : shown
      },
      provide: field => EditorView.decorations.from(field, ({ drawn }) => drawn),
    }),
    reactWidgetTheme,
  ]
}
