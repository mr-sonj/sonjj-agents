/** Tasks from notes: the open check boxes in the folders the user picked, and the sessions started from them. */

import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { loadWorkspaceProjects } from '@craft-agent/shared/projects'
import { getSessionFilePath, readSessionHeader } from '@craft-agent/shared/sessions'
import { compareNotes } from '@craft-agent/shared/sonjj/note-tasks/note-date'
import type { BoxRef, NoteTask, NoteTaskList, NoteTasksRequest, NoteTasksResult, PlaceSuggestion } from '@craft-agent/shared/sonjj/note-tasks/types'
import { loadWorkspaceConfig } from '@craft-agent/shared/workspaces'
import { isAutoWorkingDirectoryOn, resolveHomePath, routeWorkingDirectory } from '../../decisions/cwd-router'
import { Explorer, workspaceFolder } from '../files/operations'
import { walk } from '../files/walk'
import { isWithin, trashFromShell } from '../shared/trash'
import { allBoxes } from './boxes'
import { findIn, readTaskNotes, type TaskNotes, tickBoxes, tickSeen, versionOf } from './notes'
import { changeLinks, changesSaved, type NoteTaskLink, readHidden, readLinks, readSettings, sameBox, saveHidden, saveSettings } from './saved'
import { suggestPlace } from './suggest'

const MAX_TASKS = 2000

export const isNoteTasksRequest = (request: { op: string }): request is NoteTasksRequest => request.op.startsWith('noteTasks')

/** Asks the workspace's small model */
type Complete = (prompt: string) => Promise<string>

export async function runNoteTasks(root: string, workspaceRoot: string, explorer: Explorer, request: NoteTasksRequest, complete: Complete): Promise<NoteTasksResult> {
  switch (request.op) {
    case 'noteTasksSettings': return readSettings(workspaceRoot)
    case 'noteTasksSaveSettings': return saveSettings(workspaceRoot, root, request)
    case 'noteTasksList': return list(root, workspaceRoot, explorer)
    case 'noteTasksTick': return tickSeen(explorer, root, readSettings(workspaceRoot), request)
    case 'noteTasksSuggest': return suggest(root, workspaceRoot, request, complete)
    case 'noteTasksLink': return link(root, workspaceRoot, explorer, request.sessionId, request.boxes)
    case 'noteTasksHide': return hide(root, workspaceRoot, explorer, request.boxes, request.hidden)
    case 'noteTasksDismiss': return changeLinks(workspaceRoot, async links => ({ links: links.filter(link => link.id !== request.linkId), result: null }))
    default: throw new Error(`Unknown note tasks operation: ${(request as { op: string }).op}`)
  }
}

/** Without those of sessions that were deleted. */
const alive = (workspaceRoot: string, links: NoteTaskLink[]) =>
  links.filter(link => existsSync(getSessionFilePath(workspaceRoot, link.sessionId)))

function markOwners(read: TaskNotes, links: NoteTaskLink[]) {
  for (const { sessionId, boxes } of links) {
    for (const box of boxes.flatMap(ref => findIn(ref, read))) box.sessionId = sessionId
  }
}

/** Of boxes that nothing tells apart, all are as unwanted. */
function hiddenBy(ref: BoxRef, read: TaskNotes): NoteTask[] {
  const here = [...allBoxes(read.notes.get(ref.file) ?? [])].filter(box => sameBox(box.ref, ref))
  return here.length > 0 ? here : findIn(ref, read)
}

async function hide(root: string, workspaceRoot: string, explorer: Explorer, boxes: BoxRef[], hidden: boolean): Promise<null> {
  const read = await readTaskNotes(explorer, root, readSettings(workspaceRoot))
  const isMeant = (ref: BoxRef) => boxes.some(box => sameBox(box, ref))
  // It may have been hidden in another note, before it moved to this one
  saveHidden(workspaceRoot, ref => isMeant(ref) || hiddenBy(ref, read).some(box => isMeant(box.ref)), hidden ? boxes : [])
  return null
}

/** Sessions that became done while nobody ticked: the tasks were turned off, or something else wrote the session's file. */
async function tickMissed(workspaceRoot: string): Promise<void> {
  if (!readSettings(workspaceRoot).enabled) return
  const waiting = new Set(readLinks(workspaceRoot).filter(link => !link.notTicked).map(link => link.sessionId))
  for (const sessionId of waiting) {
    const path = getSessionFilePath(workspaceRoot, sessionId)
    const header = existsSync(path) ? readSessionHeader(path) : null
    if (header?.sessionStatus === 'done' || header?.kanbanColumn === 'done') await sessionDone(workspaceRoot, sessionId, console.warn)
  }
}

async function list(root: string, workspaceRoot: string, explorer: Explorer): Promise<NoteTaskList> {
  // A session that is just done may be ticking its boxes
  await changesSaved(workspaceRoot)
  await tickMissed(workspaceRoot)
  const settings = readSettings(workspaceRoot)
  const read = await readTaskNotes(explorer, root, settings)
  const { notes, texts, changed, partial, missingFolders } = read
  const links = alive(workspaceRoot, readLinks(workspaceRoot))
  markOwners(read, links)
  for (const ref of readHidden(workspaceRoot)) {
    for (const box of hiddenBy(ref, read)) box.hidden = true
  }

  const listed: NoteTaskList['notes'] = []
  let room = MAX_TASKS
  let more = false
  const isFollowed = (file: string) => settings.follow.some(followed => isWithin(join(root, file), join(root, followed)))
  const files = [...notes.keys()].map(file => ({ file, changed: changed.get(file) ?? 0, followed: isFollowed(file) }))
    // When there are too many, those are not the ones to leave out
    .sort((a, b) => Number(b.followed) - Number(a.followed) || compareNotes(a, b))
  for (const { file, followed } of files) {
    const open = notes.get(file)!.filter(task => [...allBoxes([task])].some(box => !box.done))
    more ||= open.length > room
    const tasks = open.slice(0, room)
    room -= tasks.length
    if (tasks.length > 0) listed.push({ file, path: join(root, file), version: versionOf(texts.get(file)!), ...(followed && { followed }), tasks })
  }
  const notTicked = links.filter(link => link.notTicked)
    .map(({ id, sessionId, boxes }) => ({ linkId: id, sessionId, texts: boxes.map(box => box.text) }))
  return { notes: listed, more, ...(partial && { partial }), missingFolders, notTicked }
}

const link = (root: string, workspaceRoot: string, explorer: Explorer, sessionId: string, refs: BoxRef[]): Promise<null> =>
  changeLinks(workspaceRoot, async saved => {
    const links = alive(workspaceRoot, saved)
    const read = await readTaskNotes(explorer, root, readSettings(workspaceRoot))
    markOwners(read, links)
    for (const ref of refs) {
      const boxes = findIn(ref, read)
      if (boxes.length === 0) throw new Error(`Not found in the notes, or there more than once: ${ref.text}`)
      if (boxes.some(box => box.sessionId)) throw new Error(`Already has a session: ${ref.text}`)
    }
    return { links: [...links, { id: randomUUID(), sessionId, boxes: refs }], result: null }
  })

async function suggest(root: string, workspaceRoot: string, request: { file: string; message: string }, complete: Complete): Promise<PlaceSuggestion> {
  const projects = loadWorkspaceProjects(workspaceRoot).flatMap(({ config }) =>
    config.workingDirectory ? [{ id: config.id, folder: resolveHomePath(config.workingDirectory) }] : [])
  const route = async (message: string) => {
    const answer = await routeWorkingDirectory({ root, workingDirectory: root, message, draft: true }, { askMiniModel: complete })
    return answer?.action === 'route' ? answer.target ?? null : null
  }
  return suggestPlace(root, projects, request, await walk(root), isAutoWorkingDirectoryOn(loadWorkspaceConfig(workspaceRoot)) ? route : null)
}

/** Tick the boxes a session was started from. Never throws: `warn` hears what went wrong. */
export async function sessionDone(workspaceRoot: string, sessionId: string, warn: (message: string, error: unknown) => void): Promise<void> {
  try {
    // Nearly every session: nothing else is read or written for it
    if (!readLinks(workspaceRoot).some(link => link.sessionId === sessionId)) return
    if (!readSettings(workspaceRoot).enabled) return
    await changeLinks(workspaceRoot, async links => {
      const kept: NoteTaskLink[] = []
      for (const link of links) {
        const missing = link.sessionId === sessionId ? await tickLinked(workspaceRoot, link.boxes, warn) : null
        if (!missing) kept.push(link)
        else if (missing.length > 0) kept.push({ ...link, boxes: missing, notTicked: true })
      }
      return { links: kept, result: null }
    })
  } catch (error) {
    warn(`[note-tasks] Could not tick the boxes of session ${sessionId}:`, error)
  }
}

/** Gives back the boxes that could not be ticked. */
async function tickLinked(workspaceRoot: string, boxes: BoxRef[], warn: (message: string, error: unknown) => void): Promise<BoxRef[]> {
  const root = workspaceFolder(workspaceRoot)
  if (!root) return boxes
  try {
    const explorer = new Explorer(root.path, workspaceRoot, trashFromShell)
    return (await tickBoxes(explorer, root.path, readSettings(workspaceRoot), boxes)).missing
  } catch (error) {
    warn('[note-tasks] Could not write to a note:', error)
    return boxes
  }
}
