/** Merging two changed copies of a text, given the text both started from. */

import { diffArrays } from 'diff'

/** The time grows with the square of the changes: 2000 take about a tenth of a second, and more is not merged */
const MOST_CHANGES = 2000
/** For earlier texts, of which there can be many. They are a few words behind */
const FEW_CHANGES = 500

interface Edit { from: number; to: number; lines: string[] }

/** Lines keep their own ending, so a file with CRLF stays that way */
const split = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? []

/** Null when too much changed */
function edits(base: string[], changed: string[], maxEditLength: number): Edit[] | null {
  const found: Edit[] = []
  let at = 0
  let open: Edit | null = null
  const parts = diffArrays(base, changed, { maxEditLength })
  if (!parts) return null
  for (const part of parts) {
    if (!part.added && !part.removed) {
      at += part.value.length
      open = null
      continue
    }
    if (!open) found.push(open = { from: at, to: at, lines: [] })
    if (part.added) open.lines.push(...part.value)
    else open.to = at += part.value.length
  }
  return found
}

/** Earlier texts of either side: what was sent before may come back while there is newer already */
export interface Earlier { ours: string[]; theirs: string[] }

/** Null when both changed the same lines, or lines next to each other, in different ways, or too much changed */
export function merge3(base: string, ours: string, theirs: string, earlier?: Earlier): string | null {
  if (ours === theirs || theirs === base) return ours
  if (ours === base) return theirs
  const lines = split(base)
  const left = edits(lines, split(ours), MOST_CHANGES)
  const right = left && edits(lines, split(theirs), MOST_CHANGES)
  if (!left || !right) return null
  const known = new Map<string, Edit[]>()
  const editsOf = (text: string) => {
    let found = known.get(text)
    if (!found) known.set(text, found = edits(lines, split(text), FEW_CHANGES) ?? [])
    return found
  }
  const merged: string[] = []
  const had = (texts: string[] | undefined, edit: Edit) => texts?.some(text =>
    editsOf(text).some(old => old.from === edit.from && old.to === edit.to && old.lines.join('') === edit.lines.join(''))) ?? false
  let at = 0
  while (left.length || right.length) {
    const a = left[0]
    const b = right[0]
    let next: Edit
    if (a && b && a.from <= b.to && b.from <= a.to) {
      if (a.from !== b.from || a.to !== b.to) return null
      if (a.lines.join('') === b.lines.join('') || had(earlier?.ours, b)) next = a
      else if (had(earlier?.theirs, a)) next = b
      else return null
      left.shift()
      right.shift()
    } else if (a && (!b || a.from < b.from)) next = left.shift()!
    else next = right.shift()!
    merged.push(...lines.slice(at, next.from), ...next.lines)
    at = next.to
  }
  return [...merged, ...lines.slice(at)].join('')
}
