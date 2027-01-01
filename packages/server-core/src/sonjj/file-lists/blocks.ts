/**
 * Lists of notes inside a note, for one file such as AGENTS.md to say what there is to read:
 *
 *     <!-- file-list: docs -->
 *     - [setup](docs/setup.md): How to install it
 *     <!-- /file-list -->
 *
 * One types the first line, the app the rest. `docs/**` takes the folders in it too, `docs | status, owner` shows these properties as well.
 */

import { posix } from 'node:path'
import { commentIn, endOf, MARK } from '@craft-agent/shared/sonjj/file-lists/regions'
import { withoutCode } from '../files/links'

const END = '<!-- /file-list -->'
const MAX_LISTED = 200
const MAX_TEXT = 500

export interface Wanted {
  /** From the folder of the note, `.` for that one */
  folder: string
  /** The folders in it too */
  deep: boolean
  /** Properties to show besides the description, as they were typed */
  show: string[]
}

/** `path`: from the listed folder, `/` between folders */
export interface Listed { path: string; properties: Map<string, string> }

/** Null when there is no such folder */
export type Look = (wanted: Wanted) => Promise<Listed[] | null>

export function wantedIn(line: string): Wanted | null {
  const comment = commentIn(line)
  if (!comment?.startsWith(MARK)) return null
  const [place = '', ...rest] = comment.slice(MARK.length).split('|')
  const written = place.trim()
  if (!written) return null
  const deep = /(^|\/)\*\*$/.test(written)
  const folder = posix.normalize(written.replace(/\*\*$/, '') || '.').replace(/(?<=.)\/+$/, '')
  return { folder, deep, show: rest.join('|').split(',').map(name => name.trim()).filter(Boolean) }
}

/** One line, that cannot start or end a comment */
const oneLine = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim().replace(/<!--/g, '<! --').replace(/-->/g, '-- >')
  return line.length > MAX_TEXT ? `${line.slice(0, MAX_TEXT).trimEnd()}…` : line
}

/** Readable as it stands: only what would end the link, or mean something else in it, is encoded. */
function linkTo(path: string): string {
  const safe = path.replace(/[<>%#?\\]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
  return /[\s()]/.test(safe) ? `<${safe}>` : safe
}

// Not the language of the computer: several may keep the same list
const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

function linesFor({ folder, show }: Wanted, listed: Listed[] | null): string[] {
  if (!listed) return [`- Folder not found: ${oneLine(folder)}`]
  if (listed.length === 0) return ['- No notes yet']
  const sorted = [...listed].sort((a, b) => order.compare(a.path, b.path) || (a.path < b.path ? -1 : 1))
  const lines = sorted.slice(0, MAX_LISTED).map(({ path, properties }) => {
    const name = oneLine(path.replace(/\.\w+$/, '')).replace(/[\\[\]]/g, '\\$&')
    const extra = show.flatMap(property => {
      const value = properties.get(property.toLowerCase())
      return value ? [`${oneLine(property)}: ${oneLine(value)}`] : []
    })
    const description = properties.get('description')
    return `- [${name}](${linkTo(posix.join(folder, path))})${extra.length ? ` (${extra.join(', ')})` : ''}${description ? `: ${oneLine(description)}` : ''}`
  })
  return sorted.length > MAX_LISTED ? [...lines, `- … and ${sorted.length - MAX_LISTED} more`] : lines
}

/** The note with its lists as they should be. What stands between the two comments is replaced, nothing else is touched. */
export async function withLists(text: string, look: Look): Promise<string> {
  // Somebody has to choose first
  if (!text.includes(MARK) || /^<{7} /m.test(text)) return text
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  // An example in code is no list
  const prose = withoutCode(text).split(/\r?\n/)
  const result: string[] = []
  for (let i = 0; i < lines.length; i++) {
    result.push(lines[i]!)
    const wanted = wantedIn(prose[i]!)
    if (!wanted) continue
    const end = endOf(prose, i)
    const listed = await look(wanted)
    // Still being typed, or in a template for another folder
    if (end === null && !listed) continue
    result.push(...linesFor(wanted, listed), end === null ? END : lines[end]!)
    if (end !== null) i = end
  }
  // Line ends that are not all the same stay as they are when nothing else changes
  const changed = result.join('\n') !== lines.join('\n')
  return changed ? result.join(newline) : text
}
