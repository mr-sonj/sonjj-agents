/** What of a task goes into the chat, and which boxes the chat is then for. */

import type { BoxRef, NoteTask, NoteTaskList } from '@craft-agent/shared/sonjj/note-tasks/types'

/** The tasks under one heading, or all of a note, to be done together */
export interface TaskGroup {
  file: string
  title: string
  details: ''
  /** Those above it */
  headings: string[]
  children: NoteTask[]
  /** One after the other, rather than all at once */
  inSteps?: true
}

/** What a session can be started from */
export type Job = NoteTask | TaskGroup

export interface Chosen {
  /** Those below the task */
  boxes: ReadonlySet<NoteTask>
  /** What is written under the task itself */
  details: boolean
}

export const fileOf = (job: Job) => 'ref' in job ? job.ref.file : job.file

/** Itself, or something below it */
export const isOpen = (task: NoteTask): boolean => !task.done || task.children.some(isOpen)

export const canChoose = (box: NoteTask) => !box.done && !box.sessionId

/** Also those that are over: one that is opened again takes its boxes back. */
export const chatsIn = (tasks: NoteTask[]): string[] => tasks.flatMap(({ sessionId, lastChat, children }) => {
  const id = sessionId ?? lastChat?.sessionId
  return [...(id ? [id] : []), ...chatsIn(children)]
})

/** Of open tasks, and of those listed as done. */
export const chatsOf = ({ notes, ticked = [] }: NoteTaskList): string[] => [...notes.flatMap(note => chatsIn(note.tasks)), ...ticked.flatMap(({ sessionId, lastChat }) => sessionId ?? lastChat?.sessionId ?? [])]

/** The boxes below that can be chosen. Under one that belongs to another session, none can. */
export function choices(job: Job): NoteTask[] {
  return job.children.flatMap(box => box.sessionId ? [] : [...(canChoose(box) ? [box] : []), ...choices(box)])
}

export function defaultChoice(job: Job): Chosen {
  const next = 'inSteps' in job && job.children.find(box => choices({ ...job, children: [box] }).length > 0)
  return { boxes: new Set(choices(next ? { ...job, children: [next] } : job)), details: !!job.details }
}

/** The task first. */
export const chosenRefs = (job: Job, { boxes }: Chosen): BoxRef[] =>
  [...('ref' in job ? [job] : []), ...choices(job).filter(box => boxes.has(box))].map(box => box.ref)

/** Null for a task without steps. */
export function progressOf(job: Job): { done: number; all: number } | null {
  const steps = (from: Job): NoteTask[] => from.children.flatMap(box => [box, ...steps(box)])
  const all = steps(job)
  return all.length > 0 ? { done: all.filter(box => box.done).length, all: all.length } : null
}

export const noteName = (file: string) => file.slice(file.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '')

/** The note and the headings: a few words in a list say little without them. */
function origin(job: Job): string {
  const plain = (text: string) => text.toLowerCase().replace(/[-_\s]+/g, ' ')
  // The first heading is often the name again
  return [noteName(fileOf(job)), ...job.headings].filter((text, i, all) => i === 0 || plain(text) !== plain(all[i - 1]!)).join(' › ')
}

/** `path`: of the note, for the agent to read on. It must not go to a chat whose folder is still to be picked from its message. */
export function messageFor(job: Job, { boxes, details }: Chosen, words: { partOf: string; done: string; from: string }, path?: string): string {
  const linesOf = (box: NoteTask, indent: string): string[] => {
    if (!box.done && !boxes.has(box)) return []
    const said = box.details && !box.done ? box.details.split('\n').map(line => line && `${indent}  ${line}`) : []
    return [`${indent}- ${box.title}${box.done ? ` (${words.done})` : ''}`, ...said, ...box.children.flatMap(child => linesOf(child, `${indent}  `))]
  }
  const parents = 'ref' in job ? job.ref.parents.map(text => text.replace(/\*\*|__|~~|==|`/g, '')).join(' › ') : ''
  return [
    parents ? `${job.title}\n${words.partOf}: ${parents}` : job.title,
    job.children.flatMap(box => linesOf(box, '')).join('\n'),
    details ? job.details : '',
    `${words.from}: ${origin(job)}${path ? ` (${path})` : ''}`,
  ].filter(Boolean).join('\n\n')
}

/** With `box` the other way round. Without it those below go too, with it those above come too: they make sense together. */
export function toggled(job: Job, boxes: ReadonlySet<NoteTask>, box: NoteTask): Set<NoteTask> {
  const next = new Set(boxes)
  if (boxes.has(box)) {
    for (const below of [box, ...choices(box)]) next.delete(below)
    return next
  }
  const choose = (from: NoteTask): boolean => {
    const holds = from === box || from.children.filter(choose).length > 0
    if (holds && canChoose(from)) next.add(from)
    return holds
  }
  job.children.forEach(choose)
  return next
}
