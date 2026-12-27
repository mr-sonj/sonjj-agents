/** Where the tables of a note are, and the cells in them. */

import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'

/** Where the text of a cell starts in its line of Markdown. */
export function cellStart(line: string, cell: number): number {
  const bars = [...line.matchAll(/\\.|\|/g)].filter(match => match[0] === '|').map(match => match.index + 1)
  // The bar in front of the first cell may be left out
  const starts = /^\s*\|/.test(line) ? bars : [0, ...bars]
  const start = starts[Math.min(cell, starts.length - 1)] ?? 0
  return start + /^\s?/.exec(line.slice(start))![0].length
}

/** The tables to be drawn: those that are not in a list or a quote, and without the cursor. */
export function shownTables(state: EditorState): Array<{ from: number; to: number }> {
  const { doc, selection: { main } } = state
  const found: Array<{ from: number; to: number }> = []
  syntaxTree(state).iterate({
    enter: ({ name, from, to }) => {
      if (name !== 'Table') return name === 'Document' || name === 'Body'
      const start = doc.lineAt(from).from
      const end = doc.lineAt(to).to
      // Not for a selection that reaches out of it: ⌘A should not make the note jump. One in it is text that was found
      if (main.from < start || main.to > end) found.push({ from: start, to: end })
      return false
    },
  })
  return found
}
