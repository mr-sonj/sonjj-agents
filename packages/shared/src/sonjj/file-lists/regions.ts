/** Where the lists of notes stand in a note, and taking them over into a text that is being typed. */

export const MARK = 'file-list:'

/** What is in a line that is a comment and nothing else. */
export function commentIn(line: string): string | null {
  const text = line.trim()
  return text.length < 2000 && text.startsWith('<!--') && text.endsWith('-->') && text.length >= 7 ? text.slice(4, -3).trim() : null
}

/** The line with the end of the list that starts at `start`; null when it has none. */
export function endOf(lines: string[], start: number): number | null {
  for (let i = start + 1; i < lines.length; i++) {
    const comment = commentIn(lines[i]!)
    if (comment === '/file-list') return i
    if (comment?.startsWith(MARK)) return null
  }
  return null
}

/** The lines without what is in the lists, and each list by its first line, `null` for one without an end */
function split(text: string): { rest: string[]; lists: Array<{ first: string; body: string[] | null }> } {
  const lines = text.split('\n')
  const rest: string[] = []
  const lists: Array<{ first: string; body: string[] | null }> = []
  for (let i = 0; i < lines.length; i++) {
    rest.push(lines[i]!)
    if (!commentIn(lines[i]!)?.startsWith(MARK)) continue
    const end = endOf(lines, i)
    lists.push({ first: lines[i]!.trim(), body: end === null ? null : lines.slice(i + 1, end + 1) })
    if (end !== null) i = end
  }
  return { rest, lists }
}

/**
 * The text being typed with the lists as they are on disk. Null when something else changed there too: `base` is the text both started from.
 * Lines next to each other cannot be merged otherwise, and one often goes on typing right below a list.
 */
export function withListsOf(base: string, typed: string, disk: string): string | null {
  if (!disk.includes(MARK)) return null
  const there = split(disk)
  // The end of the last line is written together with a list
  const same = (lines: string[]) => lines.map(line => line.replace(/\r$/, '')).join('\n').replace(/\n$/, '')
  if (same(split(base).rest) !== same(there.rest)) return null
  const lines = typed.split('\n')
  const result: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const first = lines[i]!
    result.push(first)
    if (!commentIn(first)?.startsWith(MARK)) continue
    const at = there.lists.findIndex(list => list.first === first.trim())
    const [list] = at < 0 ? [] : there.lists.splice(at, 1)
    if (!list?.body) continue
    result.push(...list.body)
    i = endOf(lines, i) ?? i
  }
  return result.join('\n')
}
