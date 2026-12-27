/** Where a note has blocks that are drawn: diagrams, formulas on their own lines, other notes. */

import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import { embedOf } from './embeds'

export interface Block { kind: 'mermaid' | 'math' | 'embed'; from: number; to: number; source: string }

/** Past this many lines a formula without an end is just text */
const MAX_LINES = 200

const NOT_PROSE = new Set(['InlineCode', 'FencedCode', 'CodeBlock', 'Frontmatter', 'HTMLBlock', 'HTMLTag', 'CommentBlock'])

export function isProse(state: EditorState, at: number): boolean {
  for (let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(at, 1); node; node = node.parent) {
    if (NOT_PROSE.has(node.name)) return false
  }
  return true
}

export function blocksOf(state: EditorState): Block[] {
  const { doc } = state
  const blocks: Block[] = []
  const add = (kind: Block['kind'], from: number, to: number) => blocks.push({ kind, from, to, source: doc.sliceString(from, to) })

  syntaxTree(state).iterate({
    enter: ref => {
      if (ref.name !== 'FencedCode') return ref.name === 'Document' || ref.name === 'Body'
      const info = ref.node.getChild('CodeInfo')
      const isClosed = ref.node.getChildren('CodeMark').length > 1
      if (info && isClosed && state.sliceDoc(info.from, info.to).trim().toLowerCase() === 'mermaid') add('mermaid', doc.lineAt(ref.from).from, doc.lineAt(ref.to).to)
      return false
    },
  })

  for (let number = 1; number <= doc.lines; number++) {
    const line = doc.line(number)
    if (line.text.startsWith('![[')) {
      if (embedOf(line.text) && isProse(state, line.from)) add('embed', line.from, line.to)
    } else if (line.text.startsWith('$$') && isProse(state, line.from)) {
      const rest = line.text.slice(2).trimEnd()
      let end = rest.length > 2 && rest.endsWith('$$') ? number : 0
      // `$$a$$ and more` is text with a formula in it
      if (!end && !rest.includes('$$')) {
        for (let next = number + 1; next <= Math.min(doc.lines, number + MAX_LINES) && !end; next++) if (doc.line(next).text.trimEnd().endsWith('$$')) end = next
      }
      if (!end) continue
      add('math', line.from, doc.line(end).to)
      number = end
    }
  }
  return blocks.sort((a, b) => a.from - b.from)
}
