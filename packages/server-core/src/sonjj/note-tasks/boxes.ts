/** The check boxes in a note: reading them, finding one again, ticking it. Only text, no files. */

import { noteDateOf } from '@craft-agent/shared/sonjj/note-tasks/note-date'
import type { BoxRef, NoteTask } from '@craft-agent/shared/sonjj/note-tasks/types'

/** Bullets or numbers: `- 1. text` starts a list within a list. After more than 4 spaces it is code */
const MARKERS = String.raw`(?:(?:[-*+]|\d{1,9}[.)])[ \t]{1,4})`
const BOX = new RegExp(String.raw`^\s*${MARKERS}+\[(.)\][ \t]+(.*)$`)
const OPEN_BOX = new RegExp(String.raw`^(\s*${MARKERS}+\[)[ /](?=\][ \t])`)
const DONE_BOX = new RegExp(String.raw`^(\s*${MARKERS}+\[)[^ /](?=\][ \t])`)
/** Most notes have none, and need not be read line by line */
const ANY_BOX = /\[.\][ \t]/
const HEADING = /^\uFEFF?(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/
const FENCE = new RegExp(String.raw`^\s*${MARKERS}*(${'`'}{3,}|~{3,})(.*)$`)
const FENCE_END = /^\s*(`{3,}|~{3,})\s*$/

/** The column where the text starts, a tab going on to the next multiple of 4. */
function indentOf(line: string): number {
  let column = 0
  for (const char of line) {
    if (char === '\t') column += 4 - (column % 4)
    else if (char === ' ') column++
    else if (char !== '\uFEFF') break
  }
  return column
}

/** The text without its comments, and those comments. */
function splitComments(text: string): { text: string; comments: string[] } {
  const comments: string[] = []
  let kept = ''
  let at = 0
  while (true) {
    const start = text.indexOf('<!--', at)
    const end = start < 0 ? -1 : text.indexOf('-->', start + 4)
    if (end < 0) return { text: kept + text.slice(at), comments }
    kept += text.slice(at, start)
    comments.push(text.slice(start + 4, end).trim())
    at = end + 3
  }
}

/** The comments that name a task, as boards of cards write them. Others, such as `rank:0` or `priority:high`, say something about it. */
const isKey = (comment: string) => /^(?:mission|kanban-assign):\S+$/.test(comment)

function parse(written: string): { text: string; key?: string } {
  const { text, comments } = splitComments(written)
  const [, before, id] = /^(.*?)(?:^|\s)\^([\w-]+)\s*$/.exec(text) ?? []
  const key = comments.find(isKey) ?? (id && `^${id}`)
  return { text: (id ? before! : text).replace(/\s+/g, ' ').trim(), ...(key && { key }) }
}

/** What a reader sees of it. */
const plainTitle = (text: string) => text
  .replace(/!?\[\[([^[\]]+)\]\]/g, (_, link: string) => link.slice(link.indexOf('|') + 1))
  .replace(/!?\[([^[\]]*)\]\([^()\s]*\)/g, '$1')
  .replace(/\*\*|__|~~|==|`/g, '')
  .trim()

/**
 * The code or the comment that starts on line `i`, and its last line. Null too when nothing ends it:
 * better to show a box that is in there than to lose all those after it.
 */
function blockAt(lines: string[], i: number): { end: number; isCode: boolean } | null {
  const line = lines[i]!
  const [, marks, after] = FENCE.exec(line) ?? []
  // "```a``` b" is code within a line
  const isCode = !!marks && !(marks[0] === '`' && after!.includes('`'))
  if (!isCode && !(line.trimStart().startsWith('<!--') && !line.includes('-->'))) return null
  const end = lines.findIndex((other, at) => at > i && (isCode ? FENCE_END.exec(other)?.[1]!.startsWith(marks) : other.includes('-->')))
  return end < 0 ? null : { end, isCode }
}

interface Detail { line: string; isCode: boolean }

/** Without the indent they share, and without what makes a quote or a callout of them. */
function joinDetails(details: Detail[]): string {
  const shared = Math.min(...details.filter(({ line }) => line.trim()).map(({ line }) => indentOf(line)))
  return details.flatMap(({ line, isCode }) => {
    if (!line.trim()) return ['']
    const inner = ' '.repeat(indentOf(line) - shared) + line.trimStart()
    if (isCode) return [inner]
    const said = splitComments(inner.replace(/^(?:> ?)+/, '')).text
    return /^\[![\w-]+\]/.test(said) ? [] : [said.trimEnd()]
  }).join('\n').replace(/^\n+|\n+$/g, '')
}

/** Those that are under no other, with the others in `children`. */
export function boxesIn(file: string, text: string): NoteTask[] {
  if (!ANY_BOX.test(text)) return []
  const top: NoteTask[] = []
  const headings: { level: number; title: string }[] = []
  /** The boxes the current line may be under, outermost first */
  let open: { task: NoteTask; indent: number; details: Detail[] }[] = []
  const close = (indent: number) => {
    while (open.length > 0 && open.at(-1)!.indent >= indent) {
      const { task, details } = open.pop()!
      task.details = joinDetails(details)
    }
  }

  const lines = text.split('\n').map(line => line.replace(/\r$/, ''))
  const propertiesEnd = /^\uFEFF?---[ \t]*$/.test(lines[0]!) ? lines.findIndex((line, i) => i > 0 && /^---[ \t]*$/.test(line)) : -1
  let block: ReturnType<typeof blockAt> = null
  for (const [i, line] of lines.entries()) {
    if (i <= propertiesEnd) continue
    if (block && i <= block.end) {
      if (block.isCode) open.at(-1)?.details.push({ line, isCode: true })
      continue
    }
    if (!line.trim()) {
      open.at(-1)?.details.push({ line: '', isCode: false })
      continue
    }

    const indent = indentOf(line)
    close(indent)
    const [, level, heading] = HEADING.exec(line) ?? []
    if (level) {
      while (headings.length > 0 && headings.at(-1)!.level >= level.length) headings.pop()
      headings.push({ level: level.length, title: plainTitle(splitComments(heading!).text) })
      continue
    }
    block = blockAt(lines, i)
    if (block) {
      if (block.isCode) open.at(-1)?.details.push({ line, isCode: true })
      continue
    }
    const [, mark, written] = BOX.exec(line) ?? []
    const box = written === undefined ? null : parse(written)
    if (!box?.text) {
      open.at(-1)?.details.push({ line, isCode: false })
      continue
    }
    const task: NoteTask = {
      ref: { file, text: box.text, parents: open.map(({ task }) => task.ref.text), ...(box.key && { key: box.key }) },
      title: plainTitle(box.text),
      line: i + 1,
      // `[/]` is in progress, as Obsidian users write it
      done: mark !== ' ' && mark !== '/',
      details: '',
      headings: headings.map(({ title }) => title).filter(Boolean),
      children: [],
    }
    ;(open.at(-1)?.task.children ?? top).push(task)
    open.push({ task, indent, details: [] })
  }
  close(-1)
  return top
}

/** What the note calls itself: in its properties, else its first heading. */
export function titleOf(text: string): string | null {
  const [, properties = ''] = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text) ?? []
  const [, named = ''] = /^title:[ \t]*(.*?)[ \t]*\r?$/m.exec(properties) ?? []
  const [, heading = ''] = /^\uFEFF?#[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*\r?$/m.exec(text.slice(properties.length)) ?? []
  return named.replace(/^(["'])(.*)\1$/, '$2') || plainTitle(splitComments(heading).text) || null
}

export function* allBoxes(tasks: NoteTask[]): Generator<NoteTask> {
  for (const task of tasks) {
    yield task
    yield* allBoxes(task.children)
  }
}

/** The same words in the note of another day are that day's task, but a week's note takes over from its days. */
const mayHaveMoved = (from: string, to: string): boolean => !noteDateOf(from) || !noteDateOf(to) || takesOver(from, to)

/** Whether `to` is about the day or week of `from`, or the week that day is in. */
export function takesOver(from: string, to: string): boolean {
  const [a, b] = [noteDateOf(from), noteDateOf(to)]
  if (!a || !b) return false
  const [first, last] = 'day' in a ? [a.day, a.day] : [a.from, a.to]
  return 'day' in b ? first === b.day && last === b.day : b.from <= first && last <= b.to
}

interface Index { byWords: Map<string, NoteTask[]>; byKey: Map<string, NoteTask[]> }

/** For each reading of the notes: many boxes are looked for in the same ones */
const indexes = new WeakMap<Map<string, NoteTask[]>, Index>()
const wordsOf = ({ text, parents }: BoxRef) => [text, ...parents].join('\n')

function indexOf(notes: Map<string, NoteTask[]>): Index {
  const known = indexes.get(notes)
  if (known) return known
  const boxes = [...notes.values()].flatMap(tasks => [...allBoxes(tasks)])
  const index = {
    byWords: Map.groupBy(boxes, box => wordsOf(box.ref)),
    byKey: Map.groupBy(boxes.filter(box => box.ref.key), box => box.ref.key!),
  }
  indexes.set(notes, index)
  return index
}

/** Where the box is now; one in each note when its mark was copied along. Empty when that is not certain. */
export function findBoxes(ref: BoxRef, notes: Map<string, NoteTask[]>): NoteTask[] {
  const { byWords, byKey } = indexOf(notes)
  // A block id is only good within its note
  const marked = ref.key ? (byKey.get(ref.key) ?? []).filter(box =>
    box.ref.file === ref.file || (!ref.key!.startsWith('^') && mayHaveMoved(ref.file, box.ref.file))) : []
  if (marked.length > 0 && new Set(marked.map(box => box.ref.file)).size === marked.length) return marked
  const same = byWords.get(wordsOf(ref)) ?? []
  const here = same.filter(box => box.ref.file === ref.file)
  const likely = here.length > 0 ? here : same.filter(box => mayHaveMoved(ref.file, box.ref.file))
  return likely.length === 1 ? likely : []
}

/** `lines` from 1. Those without an open box stay as they are. */
export function tickLines(text: string, lines: number[]): string {
  const chosen = new Set(lines)
  return text.split('\n')
    .map((line, i) => chosen.has(i + 1) ? line.replace(OPEN_BOX, '$1x') : line)
    .join('\n')
}

export type OpenMark = ' ' | '/'

/** What is in the open box on this line, from 1. */
export const openMark = (text: string, line: number): OpenMark =>
  OPEN_BOX.exec(text.split('\n')[line - 1] ?? '')?.[0].endsWith('/') ? '/' : ' '

/** `lines` from 1. Those without a ticked box stay as they are. */
export function untickLines(text: string, lines: number[], mark: OpenMark): string {
  const chosen = new Set(lines)
  return text.split('\n')
    .map((line, i) => chosen.has(i + 1) ? line.replace(DONE_BOX, `$1${mark}`) : line)
    .join('\n')
}
