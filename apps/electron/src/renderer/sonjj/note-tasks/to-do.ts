/** What to show of the checklist where there is little room. */

import type { NoteTask, TaskNote } from '@craft-agent/shared/sonjj/note-tasks/types'
import { currentSteps } from './arrange'

export interface ShortRow {
  note: TaskNote
  /** Of a big task: a step of it */
  task: NoteTask
}

/** The first `most` tasks, and how many are left out. Of a big one the next step stands for all. */
export function shortList(notes: TaskNote[], most: number): { rows: ShortRow[]; more: number } {
  const all = notes.flatMap(note => (note.big ? currentSteps(note) : note.tasks).map(task => ({ note, task })))
  return { rows: all.slice(0, most), more: Math.max(0, all.length - most) }
}
