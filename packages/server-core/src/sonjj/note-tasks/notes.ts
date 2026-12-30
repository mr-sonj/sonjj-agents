/** The notes with tasks on disk: reading all of them, and ticking boxes without losing what others write meanwhile. */

import { createHash } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isBigTask, noteDateOf } from '@craft-agent/shared/sonjj/note-tasks/note-date'
import type { FileContent, WriteResult } from '@craft-agent/shared/sonjj/files/types'
import type { BoxRef, NoteTask, NoteTasksSettings } from '@craft-agent/shared/sonjj/note-tasks/types'
import { noteTexts } from '../files/notes'
import { MAX_BYTES, type Explorer } from '../files/operations'
import { walkAll } from '../files/walk'
import { isWithin } from '../shared/trash'
import { allBoxes, boxesIn, findBoxes, openMark, type OpenMark, tickLines, untickLines } from './boxes'

const ATTEMPTS = 5

export interface TaskNotes {
  /** By the note's place in the root, as `/folder/note.md` */
  notes: Map<string, NoteTask[]>
  texts: Map<string, string>
  /** When those were changed that are not of a day or a week */
  changed: Map<string, number>
  partial: boolean
  missingFolders: string[]
  /** Whether it is known what is in this note now, or that it is gone */
  isKnown: (file: string) => boolean
}

/** Tells whether a note is still as it was. */
export const versionOf = (text: string) => createHash('sha1').update(text).digest('hex')

/** `findBoxes`, but in no other note while its own could not be looked at: the box may still be there. */
export function findIn(ref: BoxRef, { notes, isKnown }: TaskNotes): NoteTask[] {
  return findBoxes(ref, isKnown(ref.file) ? notes : new Map([[ref.file, notes.get(ref.file) ?? []]]))
}

/** Where to look, `.` for all of the root. */
export function foldersOf({ enabled, everywhere, folders }: NoteTasksSettings, root: string, home = homedir()): string[] {
  if (!enabled) return []
  if (!everywhere) return folders
  if (isWithin(home, root)) throw new Error('The home folder is too large to look for tasks in. Choose folders in the workspace settings')
  return ['.']
}

export async function readTaskNotes(explorer: Explorer, root: string, settings: NoteTasksSettings): Promise<TaskNotes> {
  const read: TaskNotes = { notes: new Map(), texts: new Map(), changed: new Map(), partial: false, missingFolders: [], isKnown: () => false }
  const files = new Set<string>()
  const seen = new Set<string>()
  const walkedFolders: string[] = []
  for (const folder of foldersOf(settings, root)) {
    const path = join(root, folder)
    if (!await stat(path).then(stats => stats.isDirectory(), () => false)) {
      read.missingFolders.push(folder)
      continue
    }
    const walked = await walkAll(path)
    walkedFolders.push(path)
    read.partial ||= walked.partial
    for (const file of walked.files) files.add(folder === '.' ? file : `/${folder}${file}`)
  }
  const wanted = [...files].filter(file => !settings.skip.some(skipped => isWithin(join(root, file), join(root, skipped))))
  const mayRead = (path: string) => explorer.allowed(path).then(() => true, () => false)
  for await (const { note, text } of noteTexts(root, wanted, MAX_BYTES, mayRead)) {
    // Not UTF-8: what it says is not certain
    if (!text.includes('\uFFFD')) seen.add(note)
    const tasks = boxesIn(note, text)
    if (tasks.length === 0) continue
    read.notes.set(note, tasks)
    read.texts.set(note, text)
    if (!noteDateOf(note) || isBigTask(note)) read.changed.set(note, await stat(join(root, note)).then(stats => stats.mtimeMs, () => 0))
  }
  read.isKnown = file => seen.has(file)
    || (!read.partial && !files.has(file) && walkedFolders.some(folder => isWithin(join(root, file), folder)))
  return read
}

export type BoxChange = { done: true } | { done: false; mark: OpenMark }

const rewrite = (text: string, lines: number[], to: BoxChange) => to.done ? tickLines(text, lines) : untickLines(text, lines, to.mark)

/**
 * Tick the open ones of what `pick` finds, and give back those that could not be. It is asked again
 * whenever a note was changed in between. Or open the ticked ones again, as `to` says.
 */
async function tick(explorer: Explorer, root: string, settings: NoteTasksSettings, pick: (read: TaskNotes) => NoteTask[], to: BoxChange = { done: true }): Promise<NoteTask[]> {
  let left: NoteTask[] = []
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const read = await readTaskNotes(explorer, root, settings)
    left = []
    const byFile = Map.groupBy(pick(read).filter(box => box.done !== to.done), box => box.ref.file)
    for (const [file, boxes] of byFile) {
      const path = join(root, file)
      const content = await explorer.run({ op: 'read', path }) as FileContent
      const isSame = 'text' in content && content.text === read.texts.get(file)
      const written = isSame && await explorer.run({
        op: 'write', path, text: rewrite(content.text, boxes.map(box => box.line), to), version: content.version,
      }) as WriteResult
      if (!written || 'conflict' in written) left.push(...boxes)
    }
    if (left.length === 0) break
  }
  return left
}

/** Tick these boxes. One with an open box below it that is not among them stays open, and that is as it should be. */
export async function tickBoxes(explorer: Explorer, root: string, settings: NoteTasksSettings, refs: BoxRef[]): Promise<{ missing: BoxRef[] }> {
  let found = new Map<BoxRef, NoteTask[]>()
  const left = await tick(explorer, root, settings, read => {
    found = new Map(refs.map(ref => [ref, findIn(ref, read)]))
    const chosen = new Set([...found.values()].flat())
    const isSettled = (box: NoteTask): boolean => (box.done || chosen.has(box)) && box.children.every(isSettled)
    return [...chosen].filter(isSettled)
  })
  return { missing: refs.filter(ref => found.get(ref)!.length === 0 || found.get(ref)!.some(box => left.includes(box))) }
}

export interface SeenBox { box: BoxRef; line: number; version: string }

/** The box on the `line` it was seen on, in the note as it was then (`version`). Otherwise where it is now, empty when that is not certain. */
export function locate({ box: ref, line, version }: SeenBox, read: TaskNotes): NoteTask[] {
  const isSame = versionOf(read.texts.get(ref.file) ?? '') === version
  const seen = isSame && [...allBoxes(read.notes.get(ref.file) ?? [])].find(box => box.line === line)
  return seen ? [seen] : findIn(ref, read)
}

/** A box that was just ticked or opened again: `before` and `version` are of its note */
export interface ChangedBox extends SeenBox { before: string; mark: OpenMark }

/** Tick the box the user pointed at, or open it again with `mark`. Null when it is not certain which one that is now, empty when there was nothing to do. */
export async function changeSeen(explorer: Explorer, root: string, settings: NoteTasksSettings, seen: SeenBox, to: BoxChange): Promise<ChangedBox[] | null> {
  let isThere = false
  let changed: ChangedBox[] = []
  const left = await tick(explorer, root, settings, read => {
    const found = locate(seen, read)
    isThere = found.length > 0
    const here = found.filter(box => box.ref.file === seen.box.file)
    // A copy in another note may have been ticked for itself
    const boxes = to.done || here.length === 0 ? found : here
    changed = boxes.filter(box => box.done !== to.done).map(({ ref, line }) => {
      const text = read.texts.get(ref.file)!
      return { box: ref, line, before: versionOf(text), version: versionOf(rewrite(text, [line], to)), mark: openMark(text, line) }
    })
    return boxes
  }, to)
  return isThere && left.length === 0 ? changed : null
}
