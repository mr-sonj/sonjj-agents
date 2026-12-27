/** ⌘B, ⌘I and ⌘K in a note: bold, italic, link. Pressed again they take it away. */

import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { EditorSelection, type ChangeSpec, type EditorState, type StateCommand, type TransactionSpec } from '@codemirror/state'
import { findWikiLinks } from './wiki-links'

type Mark = '**' | '*'

const NODES: Record<Mark, string> = { '**': 'StrongEmphasis', '*': 'Emphasis' }

/** What stands before the text of a line: quote, list, box, heading */
const LINE_START = /^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|#{1,6}\s+)?/

interface Part { from: number; to: number }

/** The selected text line by line, since a mark cannot go over a line's end; the word at the cursor when nothing is selected. */
function selectedParts(state: EditorState): Part[] {
  const { main } = state.selection
  if (main.empty) {
    const word = state.wordAt(main.head)
    return word ? [{ from: word.from, to: word.to }] : []
  }
  const parts: Part[] = []
  for (let at = main.from; at <= main.to;) {
    const line = state.doc.lineAt(at)
    const start = Math.max(main.from, Math.min(line.to, line.from + LINE_START.exec(line.text)![0].length))
    const text = state.sliceDoc(start, Math.max(start, Math.min(main.to, line.to)))
    // Next to a space a mark is no mark
    if (text.trim()) parts.push({ from: start + text.length - text.trimStart().length, to: start + text.trimEnd().length })
    at = line.to + 1
  }
  return parts
}

function nodeAround(state: EditorState, name: string, { from, to }: Part) {
  const tree = ensureSyntaxTree(state, to, 50) ?? syntaxTree(state)
  for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(from, 1); node; node = node.parent) {
    if (node.name === name && node.from <= from && node.to >= to) return node
  }
  return null
}

/** The change, with what was selected still selected. */
function withSelection(state: EditorState, specs: ChangeSpec[]): TransactionSpec {
  const changes = state.changes(specs)
  const { main } = state.selection
  const from = changes.mapPos(main.from, 1)
  const to = Math.max(from, changes.mapPos(main.to, -1))
  const selection = main.empty
    // At the start of the word: after the mark. Elsewhere: before the one that follows
    ? EditorSelection.cursor(state.wordAt(main.head)?.from === main.head ? from : changes.mapPos(main.head, -1))
    : main.anchor <= main.head ? EditorSelection.range(from, to) : EditorSelection.range(to, from)
  return { changes, selection, userEvent: 'input' }
}

export function toggleMark(state: EditorState, mark: Mark): TransactionSpec {
  const parts = selectedParts(state)
  const { head } = state.selection.main
  if (parts.length === 0) {
    const size = mark.length
    const isPair = state.sliceDoc(head - size, head) === mark && state.sliceDoc(head, head + size) === mark
      // Not the inner half of an empty `****`
      && (mark === '**' || state.sliceDoc(head - 2, head) !== '**' || state.sliceDoc(head - 3, head) === '***')
    return isPair
      ? { changes: { from: head - size, to: head + size }, userEvent: 'delete' }
      : { changes: { from: head, insert: mark + mark }, selection: { anchor: head + size }, userEvent: 'input' }
  }

  const marked = parts.map(part => nodeAround(state, NODES[mark], part))
  if (marked.every(node => node !== null)) {
    const unique = new Map(marked.map(node => [node.from, node]))
    return withSelection(state, [...unique.values()].flatMap(({ from, to }) =>
      [{ from, to: from + mark.length }, { from: to - mark.length, to }]))
  }
  return withSelection(state, parts.flatMap(({ from, to }, i) => marked[i] ? [] : [{ from, insert: mark }, { from: to, insert: mark }]))
}

export function toggleLink(state: EditorState): TransactionSpec {
  const { main } = state.selection
  const line = state.doc.lineAt(main.from)
  // A `[[link]]` is one already. The parser takes its inner half for a link of its own
  const isInWikiLink = findWikiLinks(line.text).some(({ from, to }) => main.empty
    ? main.head > line.from + from && main.head < line.from + to
    : main.from >= line.from + from && main.to <= line.from + to)
  if (isInWikiLink) return {}
  const node = nodeAround(state, 'Link', main)
  if (node) {
    const marks = node.getChildren('LinkMark')
    const [open, close] = marks
    // `[words]` alone lead nowhere
    if (open && close && (marks.length > 2 || node.getChild('LinkLabel'))) return withSelection(state, [{ from: node.from, to: open.to }, { from: close.from, to: node.to }])
  }
  const word = main.empty ? state.wordAt(main.head) : null
  const { from, to } = word ?? main
  const text = state.sliceDoc(from, to)
  const isAddress = /^https?:\/\/\S+$/i.test(text)
  return {
    changes: isAddress ? [{ from, insert: '[](' }, { from: to, insert: ')' }] : [{ from, insert: '[' }, { from: to, insert: ']()' }],
    // Where there is still something to type: the words, or the address
    selection: { anchor: isAddress || !text ? from + 1 : to + 3 },
    userEvent: 'input',
  }
}

const command = (change: (state: EditorState) => TransactionSpec): StateCommand => ({ state, dispatch }) => {
  if (state.readOnly) return false
  dispatch(state.update(change(state), { scrollIntoView: true }))
  return true
}

export const formatKeys = [
  { key: 'Mod-b', run: command(state => toggleMark(state, '**')) },
  { key: 'Mod-i', run: command(state => toggleMark(state, '*')) },
  { key: 'Mod-k', run: command(toggleLink) },
]
