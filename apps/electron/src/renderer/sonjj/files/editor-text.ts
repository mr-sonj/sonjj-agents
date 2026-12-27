/** Text on its way into the editor: from disk and from the clipboard. */

import { Annotation, Text, Transaction, type EditorState, type TransactionSpec } from '@codemirror/state'

/** On a change that did not come from the user */
export const fromDisk = Annotation.define<boolean>()

/** CRLF only when every line ends so: anything else would change lines nobody touched. */
export const lineEnd = (text: string) => /\r\n/.test(text) && !/(^|[^\r])\n/.test(text) ? '\r\n' : '\n'

/** With the line ends of the file. Else lines pasted into a CRLF file would go in as one. */
export const pastedText = (text: string, state: EditorState) => text.replace(/\r\n?|\n/g, state.lineBreak)

/** Put new text in, touching only what differs, so the cursor and the scroll position stay. */
export function textFromDisk(state: EditorState, text: string): TransactionSpec {
  const before = state.doc.toString()
  const after = lineEnd(text) === '\r\n' ? text.replaceAll('\r\n', '\n') : text
  const shorter = Math.min(before.length, after.length)
  let start = 0
  while (start < shorter && before[start] === after[start]) start++
  let end = 0
  while (end < shorter - start && before.at(-1 - end) === after.at(-1 - end)) end++
  return {
    changes: { from: start, to: before.length - end, insert: Text.of(after.slice(start, after.length - end).split('\n')) },
    // Not in the history: undo is for what was typed here, not for what an agent wrote
    annotations: [fromDisk.of(true), Transaction.addToHistory.of(false)],
  }
}
