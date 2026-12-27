/** The headings of a note, and finding the place that a link names after its `#`. */

import { codeReader } from './fences'

export interface Heading {
  /** As it reads: a link in it is known by the text it shows */
  title: string
  /** 1 to 6 */
  level: number
  /** Counted from 0 */
  line: number
}

/** The same for "My Part!", `my-part` and "**My** part". */
export const headingKey = (text: string) => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

export function headingsOf(text: string): Heading[] {
  const lines = text.split(/\r?\n/)
  // A # in the properties is a comment
  const end = /^\uFEFF?---[ \t]*$/.test(lines[0]!) ? lines.findIndex((line, i) => i > 0 && /^---[ \t]*$/.test(line)) : -1
  const found: Heading[] = []
  const isCode = codeReader()
  lines.forEach((line, i) => {
    if (i <= end || isCode(line)) return
    const [, marks, title] = /^ {0,3}(#{1,6})\s+(.*)$/.exec(line) ?? []
    if (!marks) return
    const shown = title!.replace(/\s+#+\s*$/, '').replace(/\[\[(?:[^[\]|]*\|)?([^[\]]*)\]\]|\[([^\]]*)\]\([^)]*\)/g, '$1$2').trim()
    if (shown) found.push({ title: shown, level: marks.length, line: i })
  })
  return found
}

/** The line of a heading, or of a block marked `^id`, counted from 0; -1 when it is not there. */
export function findHeading(text: string, heading: string): number {
  if (heading.startsWith('^')) {
    return text.split(/\r?\n/).findIndex(line => line.trimEnd().endsWith(heading) && /(^|\s)$/.test(line.trimEnd().slice(0, -heading.length)))
  }
  const wanted = headingKey(heading)
  return wanted ? headingsOf(text).find(({ title }) => headingKey(title) === wanted)?.line ?? -1 : -1
}

/**
 * Which of the headings on screen is meant, -1 for none. `isOwn`: of the note itself, not of one shown in it.
 * `index`: in the headings of the note, telling apart those of the same name.
 */
export function shownHeading(shown: Array<{ title: string; isOwn: boolean }>, { heading, index }: { heading: string; index?: number }, text: string): number {
  const wanted = headingKey(heading)
  const same = shown.flatMap(({ title, isOwn }, i) => isOwn && headingKey(title) === wanted ? [i] : [])
  const before = index === undefined ? 0 : headingsOf(text).slice(0, index).filter(({ title }) => headingKey(title) === wanted).length
  return same[before] ?? same[0] ?? -1
}
