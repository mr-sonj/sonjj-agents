/** Putting a template into a note: its text at the cursor, its properties with those of the note. */

import { Text, type ChangeSpec, type EditorState, type TransactionSpec } from '@codemirror/state'
import { splitNote } from './frontmatter'
import { frontmatterOf, propertiesEnd } from './properties-panel'
import { propertyLines, readProperties, type Scalar } from './properties'

const lines = (text: string) => Text.of(text.split(/\r?\n/))

export function insertTemplate(state: EditorState, template: string): TransactionSpec {
  const { raw, body } = splitNote(template)
  const { doc } = state
  const front = frontmatterOf(doc)
  const { main } = state.selection
  // Not in the middle of the properties
  const start = propertiesEnd(doc)
  const from = Math.max(main.from, start)
  const to = Math.max(main.to, start)
  const needsLine = front !== null && from === doc.length && from === front.to
  const text = lines(needsLine ? `\n${body}` : body)
  const changes: ChangeSpec[] = [{ from, to, insert: text }]

  if (raw.trim() && !front) {
    const at = doc.sliceString(0, 1) === '\uFEFF' ? 1 : 0
    changes.unshift({ from: at, insert: lines(`---\n${raw.trimEnd()}\n---\n`) })
  } else if (front) {
    const known = readProperties(front.yaml)
    const added = readProperties(raw) ?? []
    // Properties that cannot be read are left as they are
    const missing = known ? added.filter(({ name }) => !known.some(property => property.name === name)) : []
    const yaml = missing.map(({ name, value, lines }) => lines ? raw.slice(lines.from, lines.to).replace(/\r?\n?$/, '\n') : propertyLines(name, value as Scalar)).join('')
    if (yaml) changes.unshift({ from: front.yamlFrom + front.yaml.length, insert: lines(yaml) })
  }
  const set = state.changes(changes)
  return { changes: set, selection: { anchor: set.mapPos(to, 1) }, scrollIntoView: true, userEvent: 'input.template' }
}
