/** `![[note]]` on a line of its own, and the part of a note that a link means. */

import { codeReader } from './fences'
import { findHeading, headingsOf } from './headings'
import { isMarkdown } from './paths'
import { splitNote } from './frontmatter'
import { isImage, parseWikiLink, type WikiLink } from './wiki-links'

/** The note a line shows, when it does nothing else. */
export function embedOf(line: string): WikiLink | null {
  const inner = /^!\[\[([^[\]\n]+)\]\]\s*$/.exec(line)?.[1]
  if (!inner) return null
  const link = parseWikiLink(inner)
  // "v1.2" has no extension as far as links go, but "a.pdf" is no note
  const isOther = isImage(link.target) || (/\.(pdf|mp[34]|m4a|wav|ogg|webm|mov|canvas|base)$/i.test(link.target) && !isMarkdown(link.target))
  return isOther || (!link.target && !link.heading) ? null : link
}

export type NotePart = { text: string } | { embed: WikiLink }

/** A note cut at the notes it shows. */
export function partsOf(body: string): NotePart[] {
  const parts: NotePart[] = []
  let lines: string[] = []
  const isCode = codeReader()
  const end = () => {
    if (lines.some(line => line.trim())) parts.push({ text: lines.join('\n') })
    lines = []
  }
  for (const line of body.split('\n')) {
    const embed = isCode(line) ? null : embedOf(line)
    if (embed) {
      end()
      parts.push({ embed })
    } else lines.push(line)
  }
  end()
  return parts
}

/** The note without its properties, or what is under the heading or in the block asked for; null when that is not there. */
export function partOf(text: string, heading: string): string | null {
  if (!heading) return splitNote(text).body
  const from = findHeading(text, heading)
  if (from < 0) return null
  const lines = text.split(/\r?\n/)
  if (!heading.startsWith('^')) {
    const headings = headingsOf(text)
    const at = headings.findIndex(({ line }) => line === from)
    const next = headings.slice(at + 1).find(({ level }) => level <= headings[at]!.level)
    return lines.slice(from, next?.line).join('\n')
  }
  const marked = lines[from]!.trimEnd().slice(0, -heading.length).trimEnd()
  // On a line of its own it names what is above
  const last = marked || from === 0 ? from : lines.slice(0, from).findLastIndex(line => line.trim())
  if (last < 0) return null
  // An item of a list is a block by itself
  let first = last
  while (!/^\s*([-*+]|\d+[.)])\s/.test(lines[first]!) && first > 0 && lines[first - 1]!.trim() && !/^ {0,3}#{1,6}\s/.test(lines[first - 1]!)) first--
  return [...lines.slice(first, last), last === from ? marked : lines[last]!].join('\n')
}
