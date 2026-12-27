/** Finding notes by what is in them. Every note is read each time: there is nothing that could go out of date. */

import { join, posix } from 'node:path'
import type { TextMatch, TextSearchResult } from '@craft-agent/shared/sonjj/files/types'
import { withoutCode } from './links'
import { noteTexts } from './notes'
import { plain } from './search'
import { walkAll } from './walk'

const MAX_NOTES = 100
const MAX_LINES = 5
/** Of a long line, what is around the match */
const BEFORE = 40
const SHOWN = 200

/** The line as it is compared, and where each of its characters stands in the line itself. */
function folded(line: string): { text: string; places: number[] } {
  let text = ''
  const places: number[] = []
  let at = 0
  for (const char of line) {
    const kept = plain(char)
    text += kept
    for (let i = 0; i < kept.length; i++) places.push(at)
    at += char.length
  }
  places.push(line.length)
  return { text, places }
}

function matchAt(line: string, number: number, column: number, length: number): TextMatch {
  const start = column <= BEFORE ? 0 : column - BEFORE
  return { line: number, column, length, text: line.slice(start, start + SHOWN), at: column - start }
}

/** Not in the name of a `[[link]]`, where a `#` starts a heading, nor in an HTML tag, where it is a color, nor a number alone: `#12` is an issue, or a place in a list. */
const TAG = /!?\[\[[^[\]\n]+\]\]|<\/?[a-zA-Z][^<>\n]*>|(?<![^\s])#(?!\d+(?![\p{L}\p{M}\p{N}_/-]))([\p{L}\p{M}\p{N}_/-]+)/gu

/** Other apps keep colors in them */
const COMMENT = /<!--[\s\S]*?-->/g

/** Spaces in place of comments. After the last end none can close, and looking for it from each start would take forever. */
function withoutComments(text: string): string {
  const end = text.lastIndexOf('-->') + 3
  return end < 3 ? text : text.slice(0, end).replace(COMMENT, comment => comment.replace(/[^\n]/g, ' ')) + text.slice(end)
}

/** The tags of a note, line by line: those in its properties, and `#those` in its text. */
export function* tagsIn(text: string): Generator<{ tag: string; line: string; number: number; column: number; length: number }> {
  const lines = text.split('\n').map(line => line.replace(/\r$/, ''))
  const prose = withoutComments(withoutCode(text)).split('\n')
  const end = /^\uFEFF?---[ \t]*$/.test(lines[0]!) ? lines.findIndex((line, i) => i > 0 && /^---[ \t]*$/.test(line)) : -1
  let inTags = false
  for (const [i, line] of lines.entries()) {
    if (i > end) {
      for (const { 0: whole, 1: tag, index } of prose[i]!.matchAll(TAG)) {
        if (tag !== undefined) yield { tag, line, number: i + 1, column: index, length: whole.length }
      }
      continue
    }
    const key = /^tags?[ \t]*:/i.exec(line)?.[0]
    if (key) inTags = true
    else if (!/^\s*-(\s|$)/.test(line)) inTags = false
    if (!inTags) continue
    const from = key?.length ?? line.indexOf('-') + 1
    for (const match of line.slice(from).replace(/\s#\s.*$/, '').matchAll(/[^\s,[\]"'#]+/g)) {
      yield { tag: match[0], line, number: i + 1, column: from + match.index, length: match[0].length }
    }
  }
}

/** `wanted` without the `#`. A tag holds those below it: `a` is in `a/b`, not in `ab`. */
export function tagMatchesIn(text: string, wanted: string): { matches: TextMatch[]; more: boolean } {
  const matches: TextMatch[] = []
  // Most notes do not have it
  if (!plain(text).includes(wanted)) return { matches, more: false }
  for (const { tag, line, number, column, length } of tagsIn(text)) {
    const compared = plain(tag)
    if ((compared !== wanted && !compared.startsWith(`${wanted}/`)) || matches.at(-1)?.line === number) continue
    if (matches.length === MAX_LINES) return { matches, more: true }
    matches.push(matchAt(line, number, column, length))
  }
  return { matches, more: false }
}

export function matchesIn(text: string, wanted: string): { matches: TextMatch[]; more: boolean } {
  const matches: TextMatch[] = []
  if (!plain(text).includes(wanted)) return { matches, more: false }
  for (const [i, whole] of text.split('\n').entries()) {
    const line = whole.replace(/\r$/, '')
    const { text: compared, places } = folded(line)
    const found = compared.indexOf(wanted)
    if (found < 0) continue
    if (matches.length === MAX_LINES) return { matches, more: true }
    const column = places[found]!
    // Up to the next character: accents that stand on their own belong to the one before
    const length = places[found + wanted.length]! - column
    matches.push(matchAt(line, i + 1, column, length))
  }
  return { matches, more: false }
}

/** `mayShow`: false for a file the app never opens. */
export async function searchText(root: string, query: string, maxBytes: number, mayShow: (path: string) => Promise<boolean>, shown?: string[]): Promise<TextSearchResult> {
  const result: TextSearchResult = { notes: [], more: false }
  const wanted = plain(query.trim())
  if (wanted.length < 2) return result
  const tag = /^#(?!\d+$)([^\s#]+)$/.exec(wanted)?.[1]?.replace(/\/+$/, '')
  const { files, partial } = await walkAll(root, shown)
  if (partial) result.partial = true
  for await (const { note, text } of noteTexts(root, files, maxBytes)) {
    const { matches, more } = tag ? tagMatchesIn(text, tag) : matchesIn(text, wanted)
    const path = join(root, note)
    if (matches.length === 0 || !await mayShow(path)) continue
    if (result.notes.length === MAX_NOTES) return { ...result, more: true }
    result.more ||= more
    result.notes.push({ name: posix.basename(note), path, folder: posix.dirname(note).slice(1), matches })
  }
  return result
}
