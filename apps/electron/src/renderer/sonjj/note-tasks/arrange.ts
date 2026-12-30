/** Where each task is shown. Notes of a day or week hold what to do; check boxes in other notes mostly are steps of a guide, unless the user chose the folder. */

import { chosenFolderOf } from '@craft-agent/shared/sonjj/note-tasks/folders'
import { compareNotes, lastDay } from '@craft-agent/shared/sonjj/note-tasks/note-date'
import type { BigTask, NoteTask, TaskNote, TickedTask } from '@craft-agent/shared/sonjj/note-tasks/types'
import { canChoose, isOpen, noteName, type TaskGroup } from './message'

const RECENT_DAYS = 14

export interface Arranged {
  /** Of a chosen folder all of them, however old: what is open there is still to do */
  recent: TaskNote[]
  /** Without a date, when looking everywhere */
  others: TaskNote[]
  older: TaskNote[]
  /** With only the tasks that are hidden */
  hidden: TaskNote[]
}

const firstDay = (today: string) => new Date(Date.parse(`${today}T00:00:00Z`) - RECENT_DAYS * 24 * 60 * 60_000).toISOString().slice(0, 10)

/** A note of a day is about that day. A big task goes on for as long as someone writes in its note. */
const isOfTheseDays = (file: string, big: BigTask | undefined, first: string) =>
  big ? big.changed >= Date.parse(`${first}T00:00:00Z`) : lastDay(file) >= first

/** Of the notes whose tasks are shown first, and whatever the user ticked in the list. */
export const recentlyTicked = (ticked: TickedTask[], today: string) =>
  ticked.filter(task => task.byHand || (task.chosen && !lastDay(task.box.file)) || isOfTheseDays(task.box.file, task.big, firstDay(today)))

/** Those of a day or a week, then big tasks, the one worked on last first. Among the others the order of the server stays. */
function compareShown(a: TaskNote, b: TaskNote): number {
  const rank = (note: TaskNote) => note.big ? 1 : lastDay(note.file) ? 0 : 2
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  if (a.big && b.big) return b.big.changed - a.big.changed
  return rank(a) === 0 ? compareNotes({ ...a, changed: 0 }, { ...b, changed: 0 }) : 0
}

/** `today` as `2026-12-28`, where the user is */
export function arrange(notes: TaskNote[], today: string): Arranged {
  const first = firstDay(today)
  const withTasks = (isShown: (task: NoteTask) => boolean) =>
    notes.map(note => ({ ...note, tasks: note.tasks.filter(isShown) })).filter(note => note.tasks.some(isOpen))
  const shown = withTasks(task => !task.hidden)
  const isRecent = (note: TaskNote) => !!note.chosen || isOfTheseDays(note.file, note.big, first)
  const rest = shown.filter(note => !isRecent(note))
  return {
    recent: shown.filter(isRecent).sort(compareShown),
    others: rest.filter(note => !lastDay(note.file)),
    older: rest.filter(note => lastDay(note.file)),
    hidden: withTasks(task => !!task.hidden),
  }
}

/** What the user sees of one folder, or of all */
export interface Shown {
  recent: TaskNote[]
  ticked: TickedTask[]
  hidden: TaskNote[]
}

export interface FolderTasks extends Shown {
  /** As in the settings */
  folder: string
  name: string
}

/** What to call each folder: its last part, or all of it when that says too little. */
function namesOf(folders: string[]): Map<string, string> {
  const lastPart = (folder: string) => folder.slice(folder.lastIndexOf('/') + 1)
  const isShared = (name: string) => folders.filter(folder => lastPart(folder) === name).length > 1
  return new Map(folders.map(folder => [folder, isShared(lastPart(folder)) ? folder : lastPart(folder)]))
}

/** The name of the chosen folder a note is in. */
export function folderNameOf(folders: string[]): (file: string) => string | undefined {
  const names = namesOf(folders)
  return file => names.get(chosenFolderOf(file, folders) ?? '')
}

/** Everything by the folder the user chose, in the order of the settings, also those with nothing to do. A folder within another has its own. */
export function byFolder({ recent, ticked, hidden }: Shown, folders: string[]): FolderTasks[] {
  const isIn = (folder: string, file: string) => chosenFolderOf(file, folders) === folder
  return [...namesOf(folders)].map(([folder, name]) => ({
    folder, name,
    recent: recent.filter(note => isIn(folder, note.file)),
    ticked: ticked.filter(task => isIn(folder, task.box.file)),
    hidden: hidden.filter(note => isIn(folder, note.file)),
  }))
}

/** The end of the day or week it is about. A big task, or a note without a date, is as new as its last change. */
function timeOf(file: string, { big, changed = 0 }: { big?: BigTask; changed?: number }): number {
  if (big) return big.changed
  return lastDay(file) ? Date.parse(`${lastDay(file)}T23:59:59Z`) : changed
}

/** Newest first, whatever kind of note and from whichever folder. What the user ticked in the list stays on top, the latest first. */
export function byTime({ recent, ticked, hidden }: Shown): Shown {
  const notes = (of: TaskNote[]) => [...of].sort((a, b) => timeOf(b.file, b) - timeOf(a.file, a))
  const others = ticked.filter(task => !task.byHand).sort((a, b) => timeOf(b.box.file, b) - timeOf(a.box.file, a))
  return { recent: notes(recent), ticked: [...ticked.filter(task => task.byHand), ...others], hidden: notes(hidden) }
}

/** Tasks that nothing is being done about yet. A big one counts once. */
export const countToDo = (notes: TaskNote[]) => notes.reduce((sum, note) => {
  const waiting = note.tasks.filter(canChoose).length
  if (!note.big) return sum + waiting
  return sum + (waiting > 0 && !note.tasks.some(task => !task.done && task.sessionId) ? 1 : 0)
}, 0)

/** What to show of a big task that is folded: the steps that have a chat, and the next one. */
export function currentSteps(note: TaskNote): NoteTask[] {
  const open = note.tasks.filter(isOpen)
  const next = open.find(canChoose) ?? open[0]
  return open.filter(task => task === next || task.sessionId)
}

/** The tasks of a note by the heading they are under; headings that all of them share are left out of the titles. */
export function groupsOf(note: TaskNote): TaskGroup[] {
  if (note.big) return [{ file: note.file, title: note.big.title, details: '', headings: [], children: note.tasks, inSteps: true }]
  const first = note.tasks[0]?.headings ?? []
  const differs = first.findIndex((heading, i) => note.tasks.some(task => task.headings[i] !== heading))
  const shared = first.slice(0, differs < 0 ? first.length : differs)
  const groups = new Map<string, TaskGroup>()
  for (const task of note.tasks) {
    const title = task.headings.slice(shared.length).join(' › ')
    const group = groups.get(title)
    if (group) group.children.push(task)
    else groups.set(title, { file: note.file, title: title || noteName(note.file), details: '', headings: shared, children: [task] })
  }
  return [...groups.values()]
}
