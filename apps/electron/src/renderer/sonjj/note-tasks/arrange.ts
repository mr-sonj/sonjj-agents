/** Where each task is shown. Notes of a day or week hold what to do; check boxes in other notes mostly are steps of a guide, unless the user follows the note. */

import { compareNotes, lastDay } from '@craft-agent/shared/sonjj/note-tasks/note-date'
import type { NoteTask, TaskNote } from '@craft-agent/shared/sonjj/note-tasks/types'
import { canChoose, noteName, type TaskGroup } from './message'

const RECENT_DAYS = 14

export interface Arranged {
  /** Those that are followed too, after those with a date */
  recent: TaskNote[]
  /** Without a date, and not followed */
  others: TaskNote[]
  older: TaskNote[]
  /** With only the tasks that are hidden */
  hidden: TaskNote[]
}

/** `today` as `2026-12-28`, where the user is */
export function arrange(notes: TaskNote[], today: string): Arranged {
  const first = new Date(Date.parse(`${today}T00:00:00Z`) - RECENT_DAYS * 24 * 60 * 60_000).toISOString().slice(0, 10)
  const withTasks = (isShown: (task: NoteTask) => boolean) =>
    notes.map(note => ({ ...note, tasks: note.tasks.filter(isShown) })).filter(note => note.tasks.length > 0)
  const shown = withTasks(task => !task.hidden)
  const isRecent = (note: TaskNote) => !!note.followed || lastDay(note.file) >= first
  const rest = shown.filter(note => !isRecent(note))
  return {
    // Among those without a date, the order of the server stays
    recent: shown.filter(isRecent).sort((a, b) => lastDay(a.file) || lastDay(b.file) ? compareNotes({ ...a, changed: 0 }, { ...b, changed: 0 }) : 0),
    others: rest.filter(note => !lastDay(note.file)),
    older: rest.filter(note => lastDay(note.file)),
    hidden: withTasks(task => !!task.hidden),
  }
}

/** Tasks that nothing is being done about yet. */
export const countToDo = (notes: TaskNote[]) => notes.reduce((sum, note) => sum + note.tasks.filter(canChoose).length, 0)

/** The tasks of a note by the heading they are under; headings that all of them share are left out of the titles. */
export function groupsOf(note: TaskNote): TaskGroup[] {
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
