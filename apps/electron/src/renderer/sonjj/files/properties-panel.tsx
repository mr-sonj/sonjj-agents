/** The properties of a note in the editor: a table in place of the YAML, until the cursor goes into it. */

import * as React from 'react'
import { StateField, Text, type EditorState, type TransactionSpec } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { AddProperty, PropertiesTable } from './PropertiesTable'
import { propertyLines, readProperties, type Property } from './properties'
import { ReactWidget, reactWidgetTheme } from './react-widget'

interface Frontmatter {
  from: number
  to: number
  /** The YAML between the two lines */
  yaml: string
  yamlFrom: number
}

/** Past this many lines there is no end to be expected */
const MAX_LINES = 1000

export function frontmatterOf(doc: Text): Frontmatter | null {
  const first = doc.line(1)
  if (!/^\uFEFF?---[ \t]*$/.test(first.text)) return null
  for (let i = 2; i <= Math.min(doc.lines, MAX_LINES); i++) {
    const line = doc.line(i)
    if (/^---[ \t]*$/.test(line.text)) return { from: first.from, to: line.to, yaml: doc.sliceString(first.to + 1, line.from), yamlFrom: first.to + 1 }
  }
  return null
}

/** Where the text of a note starts. */
export function propertiesEnd(doc: Text): number {
  const front = frontmatterOf(doc)
  return front ? Math.min(front.to + 1, doc.length) : 0
}

/** Written as lists from the start, as other note apps expect */
const LISTS = new Set(['tags', 'aliases', 'cssclasses'])

/** Change one property's lines, found again in the text as it is now. */
function change(view: EditorView, name: string, linesFor: (before: string) => string) {
  const front = frontmatterOf(view.state.doc)
  const lines = front && readProperties(front.yaml)?.find(property => property.name === name)?.lines
  if (lines) replace(view, front.yamlFrom + lines.from, front.yamlFrom + lines.to, linesFor(front.yaml.slice(lines.from, lines.to)))
}

function replace(view: EditorView, from: number, to: number, lines: string) {
  // As a Text, for the line ends to be those of the file
  view.dispatch({ changes: { from, to, insert: Text.of(lines.split('\n')) }, userEvent: 'input' })
}

class Panel extends ReactWidget {
  constructor(private readonly yaml: string, private readonly properties: Property[], private readonly follow: (url: string) => void) { super() }

  override eq(other: Panel) { return other.yaml === this.yaml }

  protected draw(view: EditorView) {
    return (
      <PropertiesTable
        properties={this.properties}
        onFollowLink={this.follow}
        changes={{
          set: (name, value) => change(view, name, before => propertyLines(name, value, before)),
          remove: name => change(view, name, () => ''),
          add: name => view.dispatch(addProperty(view.state, name)),
          editYaml: () => {
            const front = frontmatterOf(view.state.doc)
            if (front) view.dispatch({ selection: { anchor: front.yamlFrom } })
            view.focus()
          },
        }}
      />
    )
  }
}

/** Over a note that has no properties yet. */
class NoProperties extends ReactWidget {
  override eq() { return true }
  protected draw(view: EditorView) {
    return <div className="pb-2"><AddProperty taken={[]} onAdd={name => view.dispatch(addProperty(view.state, name))} /></div>
  }
}

/** Add an empty property, with the lines around it when it is the first. */
export function addProperty(state: EditorState, name: string): TransactionSpec {
  const front = frontmatterOf(state.doc)
  const lines = propertyLines(name, LISTS.has(name) ? [] : null)
  // A byte order mark stays the first thing in the file
  const at = front ? front.yamlFrom + front.yaml.length : state.doc.sliceString(0, 1) === '\uFEFF' ? 1 : 0
  const changes = state.changes({ from: at, insert: Text.of((front ? lines : `---\n${lines}---\n`).split('\n')) })
  // A cursor at the start of the note stays with its text: in the properties, it would show them as YAML
  return { changes, selection: state.selection.map(changes, 1), userEvent: 'input' }
}

export function propertiesPanel(follow: (url: string) => void) {
  const draw = (state: EditorState): DecorationSet => {
    const front = frontmatterOf(state.doc)
    // Not over a line of its own at the top, nor over properties whose end is still to be typed
    if (!front) return /^\uFEFF?---/.test(state.doc.line(1).text) ? Decoration.none : Decoration.set(Decoration.widget({ widget: new NoProperties(), block: true, side: -1 }).range(0))
    const { main } = state.selection
    // Not for a selection that reaches out of them: ⌘A should not make the note jump. One in them is text that was found
    if (main.from >= front.from && main.to <= front.to && main.from < front.to) return Decoration.none
    const properties = readProperties(front.yaml)
    if (!properties) return Decoration.none
    return Decoration.set(Decoration.replace({ widget: new Panel(front.yaml, properties, follow), block: true }).range(front.from, front.to))
  }
  return [
    StateField.define<DecorationSet>({
      create: draw,
      update: (shown, transaction) => transaction.docChanged || transaction.selection ? draw(transaction.state) : shown,
      provide: field => EditorView.decorations.from(field),
    }),
    reactWidgetTheme,
  ]
}
