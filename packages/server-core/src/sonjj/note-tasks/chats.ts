/** Keeps the boxes in the notes and the chats started from them the same: done on one side is done on the other. */

import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { getSessionFilePath, readSessionHeader } from '@craft-agent/shared/sessions'
import type { BoxRef } from '@craft-agent/shared/sonjj/note-tasks/types'
import { loadStatusConfig } from '@craft-agent/shared/statuses'
import { takesOver } from './boxes'
import { findIn, type TaskNotes } from './notes'
import type { NoteTaskLink } from './saved'

type NewStatus = 'done' | 'todo' | 'needs-review'
export type SetStatus = (sessionId: string, status: NewStatus) => Promise<void>
export type Warn = (message: string, error: unknown) => void

export interface Chat { name?: string; status?: string; column?: string }

/** Null when it was deleted, or its folder is not there for now. */
export function chatOf(workspaceRoot: string, sessionId: string): Chat | null {
  const path = getSessionFilePath(workspaceRoot, sessionId)
  if (!existsSync(path)) return null
  const header = readSessionHeader(path)
  return { name: header?.name, status: header?.sessionStatus, column: header?.kanbanColumn }
}

export const isDone = (chat: Chat | null) => chat?.status === 'done' || chat?.column === 'done'

/** Another chat may take over its boxes. */
export const isOver = (chat: Chat | null) => !chat || (chat.status === 'cancelled' && chat.column !== 'done')

/** Also with a status of the user's own that stands for done */
const isClosed = (workspaceRoot: string, status: string | undefined) =>
  loadStatusConfig(workspaceRoot).statuses.find(({ id }) => id === status)?.category === 'closed'

interface Sessions {
  setSessionStatus(sessionId: string, status: NewStatus): Promise<void>
  setKanbanColumn(sessionId: string, column: string | null): Promise<void>
}

/** The card was put in a column by hand: it must not stay in one that says something else. */
export const statusSetter = (workspaceRoot: string, sessions: Sessions): SetStatus => async (sessionId, status) => {
  const column = chatOf(workspaceRoot, sessionId)?.column
  const isWrong = status === 'needs-review' ? column === 'done' : column !== status
  if (column && isWrong) await sessions.setKanbanColumn(sessionId, null)
  await sessions.setSessionStatus(sessionId, status)
  // It does nothing for a chat it has not loaded, such as one that was just synced to this disk
  if (chatOf(workspaceRoot, sessionId)?.status !== status) throw new Error(`The status did not become ${status}`)
}

/** `tick` gives back the boxes that could not be ticked; `read` the notes after that. */
export async function tickPending(chat: Chat | null, links: NoteTaskLink[], sessionId: string, tick: (boxes: BoxRef[]) => Promise<BoxRef[]>, read: () => Promise<TaskNotes>): Promise<NoteTaskLink[]> {
  const after: NoteTaskLink[] = []
  for (const link of links) {
    if (link.sessionId !== sessionId || link.ticked) {
      after.push(link)
      continue
    }
    const { notTicked: _, ...known } = link
    const rest = { ...known, ...(chat && { name: chat.name, status: chat.status }) }
    const missing = await tick(link.boxes)
    const others = link.boxes.filter(box => !missing.includes(box))
    const notes = others.length > 0 ? await read() : null
    // One with an open box below it stayed open, and is free for another chat
    const ticked = others.flatMap(box => tickedAt(box, notes!) ?? [])
    if (ticked.length > 0) after.push({ ...rest, boxes: ticked, ticked: true })
    if (missing.length > 0) after.push({ ...rest, ...(ticked.length > 0 && { id: randomUUID() }), boxes: missing, notTicked: true })
  }
  return after
}

/** Where the box is now, when it is ticked there. */
function tickedAt(ref: BoxRef, read: TaskNotes): BoxRef | null {
  const found = findIn(ref, read)
  if (found.length === 0 || !found.every(box => box.done)) return null
  return (found.find(box => box.ref.file === ref.file) ?? found[0]!).ref
}

/** That box itself, and not just the same words in another note */
export const isSameBox = (ref: BoxRef, found: BoxRef) => found.file === ref.file || (!!ref.key && found.key === ref.key)

/** The boxes of the link that are ticked. In another note only when that is where they went: the same words may have been ticked there long ago. */
const tickedOf = ({ boxes, movedTo = [] }: NoteTaskLink, read: TaskNotes): BoxRef[] => boxes.flatMap(ref => {
  const at = tickedAt(ref, read)
  return at && (isSameBox(ref, at) || takesOver(ref.file, at.file) || movedTo.includes(at.file)) ? [at] : []
})

/** Remembers the other notes its open boxes are in now. */
function followed(link: NoteTaskLink, read: TaskNotes): NoteTaskLink {
  const known = link.movedTo ?? []
  const files = link.boxes.flatMap(ref => findIn(ref, read).filter(box => !box.done && !isSameBox(ref, box.ref)).map(box => box.ref.file))
  const added = [...new Set(files)].filter(file => !known.includes(file))
  return added.length > 0 ? { ...link, movedTo: [...known, ...added] } : link
}

/** The link with only the boxes that `isKept`, null without any. That the others are ticked already is no news for the chat. */
export function keepBoxes(link: NoteTaskLink, isKept: (box: BoxRef) => boolean, read: TaskNotes): NoteTaskLink | null {
  const boxes = link.boxes.filter(isKept)
  if (boxes.length === link.boxes.length) return link
  if (boxes.length === 0) return null
  const { notTicked: _, ...rest } = link
  return tickedOf({ ...link, boxes }, read).length === boxes.length ? { ...rest, boxes, ticked: true } : { ...link, boxes }
}

/** In its own note only: the same words elsewhere may be another task. */
function isOpenAgain(ref: BoxRef, read: TaskNotes): boolean {
  const here = findIn(ref, read).filter(box => box.ref.file === ref.file)
  return here.length > 0 && here.every(box => !box.done)
}

/**
 * What changed in the notes since the last time goes to the chats. `ticked` remembers how the boxes were:
 * only a change counts, so a chat that is opened again by hand is not done at once because of its old ticks.
 */
export async function settle(workspaceRoot: string, links: NoteTaskLink[], read: TaskNotes, setStatus: SetStatus, warn: Warn): Promise<NoteTaskLink[]> {
  const after: NoteTaskLink[] = []
  for (const [sessionId, before] of Map.groupBy(links, link => link.sessionId)) {
    const chat = chatOf(workspaceRoot, sessionId)
    if (!chat) {
      // It may come back, and then has to hear what changed
      after.push(...before)
      continue
    }
    let opened = false
    let closed = false
    let now = before.map((link): NoteTaskLink => {
      if (link.ticked) {
        if (!link.boxes.some(box => isOpenAgain(box, read))) return link
        opened = true
        const { ticked: _, ...rest } = link
        return rest
      }
      const boxes = tickedOf(link, read)
      if (boxes.length < link.boxes.length) return followed(link, read)
      closed = true
      const { notTicked: _, movedTo: __, ...rest } = link
      return { ...rest, boxes, ticked: true }
    })
    try {
      if (opened && isDone(chat)) await setStatus(sessionId, 'todo')
      else if (closed && !isDone(chat) && !isClosed(workspaceRoot, chat.status) && now.every(link => link.ticked)) await setStatus(sessionId, 'done')
    } catch (error) {
      // As before, to try again
      warn(`[note-tasks] Could not change the status of session ${sessionId}:`, error)
      now = before
    }
    const current = chatOf(workspaceRoot, sessionId)
    after.push(...now.map(link => {
      if (!current) return link
      const { notTicked, ...rest } = link
      const isWaiting = notTicked && isDone(current)
      if (link.name === current.name && link.status === current.status && !!notTicked === !!isWaiting) return link
      return { ...rest, name: current.name, status: current.status, ...(isWaiting && { notTicked }) }
    }))
  }
  return after.length === links.length && after.every(link => links.includes(link)) ? links : after
}

/** What a chat becomes when its card is put in this column. Null to leave it as it is. */
export function statusWhenMoved(workspaceRoot: string, before: Chat, column: string | undefined): 'done' | 'todo' | null {
  // A status of the user's own may stand for done as well
  const isFinished = before.status !== 'cancelled' && isClosed(workspaceRoot, before.status)
  if (column === 'done') return isFinished ? null : 'done'
  return isFinished && isDone(before) ? 'todo' : null
}

/** What a chat becomes when its agent stops. Null to leave it as it is. */
export function statusWhenStopped(workspaceRoot: string, status: string | undefined): 'needs-review' | null {
  const { statuses } = loadStatusConfig(workspaceRoot)
  if (isClosed(workspaceRoot, status) || status === 'needs-review') return null
  return statuses.some(({ id, category }) => id === 'needs-review' && category === 'open') ? 'needs-review' : null
}
