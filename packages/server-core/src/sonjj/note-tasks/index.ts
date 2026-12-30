/** Tasks from notes: the open check boxes in the folders the user picked, and the sessions started from them. */

import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { loadWorkspaceProjects } from '@craft-agent/shared/projects'
import { chosenFolderOf } from '@craft-agent/shared/sonjj/note-tasks/folders'
import { compareNotes, isBigTask, lastDay, noteDateOf } from '@craft-agent/shared/sonjj/note-tasks/note-date'
import type { BigTask, BoxRef, NoteTask, NoteTaskList, NoteTasksOperations, NoteTasksRequest, NoteTasksResult, NoteTasksSettings, PlaceSuggestion, TickedTask } from '@craft-agent/shared/sonjj/note-tasks/types'
import { loadWorkspaceConfig } from '@craft-agent/shared/workspaces'
import { isAutoWorkingDirectoryOn, resolveHomePath, routeWorkingDirectory } from '../../decisions/cwd-router'
import { Explorer, workspaceFolder } from '../files/operations'
import { walk } from '../files/walk'
import { isWithin, trashFromShell } from '../shared/trash'
import { allBoxes, titleOf } from './boxes'
import { type Chat, chatOf, isDone, isOver, isSameBox, keepBoxes, type SetStatus, settle, statusWhenMoved, statusWhenStopped, tickPending, type Warn } from './chats'
import { type ChangedBox, changeSeen, findIn, locate, readTaskNotes, type TaskNotes, tickBoxes, versionOf } from './notes'
import { changeLinks, type NoteTaskLink, readHidden, readLinks, readSettings, readTicked, sameBox, saveHidden, saveSettings, saveTicked, type TickedBox } from './saved'
import { suggestPlace } from './suggest'

const MAX_TASKS = 2000
/** Of each kind of note, in each folder the user chose, for one with many not to leave out the others; else in all */
const MAX_TICKED_LISTED = 300
/** Links whose chat is over, or whose boxes are ticked */
const MAX_FINISHED = 500

export { statusSetter } from './chats'

export const isNoteTasksRequest = (request: { op: string }): request is NoteTasksRequest => request.op.startsWith('noteTasks')

/** Asks the workspace's small model */
type Complete = (prompt: string) => Promise<string>

export async function runNoteTasks(root: string, workspaceRoot: string, explorer: Explorer, request: NoteTasksRequest, complete: Complete, setStatus: SetStatus): Promise<NoteTasksResult> {
  switch (request.op) {
    case 'noteTasksSettings': return forOldApps(readSettings(workspaceRoot))
    case 'noteTasksSaveSettings': return forOldApps(saveSettings(workspaceRoot, root, request))
    case 'noteTasksList': return list(root, workspaceRoot, explorer, setStatus)
    case 'noteTasksTick': return tick(root, workspaceRoot, explorer, request)
    case 'noteTasksUntick': return untick(root, workspaceRoot, explorer, request)
    case 'noteTasksSuggest': return suggest(root, workspaceRoot, request, complete)
    case 'noteTasksLink': return link(root, workspaceRoot, explorer, request.sessionId, request.boxes)
    case 'noteTasksHide': return hide(root, workspaceRoot, explorer, request.boxes, request.hidden)
    case 'noteTasksDismiss': return changeLinks(workspaceRoot, async links => ({ links: links.filter(link => link.id !== request.linkId), result: null }))
    case 'noteTasksUnlink': return unlink(root, workspaceRoot, explorer, request)
    default: throw new Error(`Unknown note tasks operation: ${(request as { op: string }).op}`)
  }
}

/** Apps up to 1.7.1 cannot do without it. */
const forOldApps = (settings: NoteTasksSettings): NoteTasksSettings => ({ ...settings, follow: [] })

function markOwners(workspaceRoot: string, read: TaskNotes, links: NoteTaskLink[]) {
  for (const { sessionId, boxes, name, status, ticked } of links) {
    const chat = chatOf(workspaceRoot, sessionId)
    // Once it is done, the same words in another note are a new task
    const isIts = (ref: BoxRef, box: NoteTask) => !ticked || box.done || isSameBox(ref, box.ref)
    for (const box of boxes.flatMap(ref => findIn(ref, read).filter(found => isIts(ref, found)))) {
      if (isOver(chat)) box.lastChat = { sessionId, name, status, ...(!chat && { gone: true as const }) }
      else box.sessionId = sessionId
    }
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

/** No line moved, so what was known of the other boxes in these notes still holds. */
const afterChange = (ticked: TickedBox[], changed: ChangedBox[]) => ticked.map(known => {
  const change = changed.find(({ box, before }) => box.file === known.box.file && before === known.version)
  return change ? { ...known, version: change.version } : known
})

async function tick(root: string, workspaceRoot: string, explorer: Explorer, request: NoteTasksOperations['noteTasksTick']['request']): Promise<boolean> {
  const changed = await changeSeen(explorer, root, readSettings(workspaceRoot), request, { done: true })
  if (!changed) return false
  const added = changed.map(({ box, line, version, mark }) => ({ box, line, version, mark }))
  if (added.length > 0) saveTicked(workspaceRoot, [...added, ...afterChange(readTicked(workspaceRoot), changed)])
  return true
}

async function untick(root: string, workspaceRoot: string, explorer: Explorer, { box, line, version }: NoteTasksOperations['noteTasksUntick']['request']): Promise<boolean> {
  const same = readTicked(workspaceRoot).filter(known => sameBox(known.box, box))
  const known = same.find(other => other.line === line) ?? same[0]
  const seen = version === undefined ? known : { box, line, version }
  if (!seen) return false
  const changed = await changeSeen(explorer, root, readSettings(workspaceRoot), seen, { done: false, mark: known?.mark ?? ' ' })
  if (!changed) return false
  const isKnown = (other: TickedBox) => !!known && sameBox(other.box, known.box) && other.line === known.line
  saveTicked(workspaceRoot, afterChange(readTicked(workspaceRoot).filter(other => !isKnown(other)), changed))
  return true
}

const bigTaskOf = (file: string, read: TaskNotes): { big?: BigTask } =>
  isBigTask(file) ? { big: { title: titleOf(read.texts.get(file)!) ?? noteDateOf(file)!.rest, changed: read.changed.get(file) ?? 0 } } : {}

const changedOf = (file: string, { changed }: TaskNotes): { changed?: number } =>
  !lastDay(file) && changed.has(file) ? { changed: changed.get(file)! } : {}

const isOpen = (task: NoteTask) => [...allBoxes([task])].some(box => !box.done)

/** Ticked boxes that are not just steps of another ticked one. */
const doneIn = (tasks: NoteTask[]): NoteTask[] => tasks.flatMap(task => task.done ? [task] : doneIn(task.children))

/** What is ticked: by the user in the list, then whatever else is in these `files`. */
function tickedIn(root: string, workspaceRoot: string, read: TaskNotes, files: { file: string; changed: number }[]): TickedTask[] {
  const found = new Map<NoteTask, TickedTask>()
  const { everywhere, folders } = readSettings(workspaceRoot)
  const isChosen = !everywhere
  // The app leaves out old ones by the day for one kind and by the last change for another: each has its own newest
  const kindOf = (file: string) => isBigTask(file) ? 1 : lastDay(file) ? 0 : 2
  const counts = new Map<string, number>()
  const placeOf = (file: string) => `${kindOf(file)}:${isChosen ? chosenFolderOf(file, folders) : ''}`
  const isFull = (file: string) => (counts.get(placeOf(file)) ?? 0) >= MAX_TICKED_LISTED
  const add = (task: NoteTask, byHand: boolean) => {
    if (!task.done || found.has(task) || isFull(task.ref.file)) return
    const { ref, title, line, sessionId, lastChat } = task
    counts.set(placeOf(ref.file), (counts.get(placeOf(ref.file)) ?? 0) + 1)
    found.set(task, {
      box: ref, title, line, version: versionOf(read.texts.get(ref.file)!), path: join(root, ref.file),
      ...(sessionId && { sessionId }), ...(lastChat && { lastChat }), ...bigTaskOf(ref.file, read), ...changedOf(ref.file, read), ...(byHand && { byHand }), ...(isChosen && { chosen: true as const }),
    })
  }
  for (const known of readTicked(workspaceRoot)) locate(known, read).forEach(task => add(task, true))
  const newest = files.filter(note => isChosen || lastDay(note.file))
    .sort((a, b) => kindOf(a.file) - kindOf(b.file) || (kindOf(a.file) === 1 ? b.changed - a.changed : 0) || compareNotes(a, b))
  for (const { file } of newest) {
    if (isFull(file)) continue
    // The steps of a big task are listed with it until all are done
    if (isBigTask(file) && read.notes.get(file)!.some(isOpen)) continue
    doneIn(read.notes.get(file)!).forEach(task => add(task, false))
  }
  return [...found.values()]
}

/** The notes and the links, once what is done on one side is done on the other. */
const readInStep = (root: string, workspaceRoot: string, explorer: Explorer, settings: NoteTasksSettings, setStatus: SetStatus) =>
  // In turn: a session that is just done may be ticking its boxes
  changeLinks(workspaceRoot, async saved => {
    let links = saved
    if (settings.enabled) {
      // Done while nobody ticked: the tasks were turned off, or something else wrote the session's file
      for (const sessionId of new Set(saved.filter(link => !link.ticked && !link.notTicked).map(link => link.sessionId))) {
        if (isDone(chatOf(workspaceRoot, sessionId))) links = await tickSession(workspaceRoot, links, sessionId, console.warn)
      }
    }
    const read = await readTaskNotes(explorer, root, settings)
    if (settings.enabled) links = await settle(workspaceRoot, links, read, setStatus, console.warn)
    return { links, result: { read, links } }
  })

async function list(root: string, workspaceRoot: string, explorer: Explorer, setStatus: SetStatus): Promise<NoteTaskList> {
  const settings = readSettings(workspaceRoot)
  const { read, links } = await readInStep(root, workspaceRoot, explorer, settings, setStatus)
  const { notes, texts, changed, partial, missingFolders } = read
  markOwners(workspaceRoot, read, links)
  for (const ref of readHidden(workspaceRoot)) {
    for (const box of hiddenBy(ref, read)) box.hidden = true
  }

  const listed: NoteTaskList['notes'] = []
  let room = MAX_TASKS
  let more = false
  const files = [...notes.keys()].map(file => ({ file, changed: changed.get(file) ?? 0 }))
    // When there are too many, those are not the ones to leave out
    .sort(compareNotes)
  for (const { file } of files) {
    const open = notes.get(file)!.filter(isOpen)
    more ||= open.length > room
    const chosen = new Set(open.slice(0, room))
    room -= chosen.size
    const tasks = notes.get(file)!.filter(task => chosen.has(task) || (chosen.size > 0 && isBigTask(file) && !isOpen(task)))
    if (tasks.length > 0) listed.push({ file, path: join(root, file), version: versionOf(texts.get(file)!), ...(!settings.everywhere && { chosen: true as const }), ...bigTaskOf(file, read), ...changedOf(file, read), tasks })
  }
  const notTicked = links.filter(link => link.notTicked && chatOf(workspaceRoot, link.sessionId))
    .map(({ id, sessionId, boxes }) => ({ linkId: id, sessionId, texts: boxes.map(box => box.text) }))
  return { notes: listed, more, ...(partial && { partial }), missingFolders, notTicked, ticked: tickedIn(root, workspaceRoot, read, files) }
}

const link = (root: string, workspaceRoot: string, explorer: Explorer, sessionId: string, refs: BoxRef[]): Promise<null> =>
  changeLinks(workspaceRoot, async links => {
    const read = await readTaskNotes(explorer, root, readSettings(workspaceRoot))
    markOwners(workspaceRoot, read, links)
    const taken = new Set<NoteTask>()
    for (const ref of refs) {
      const boxes = findIn(ref, read)
      if (boxes.length === 0) throw new Error(`Not found in the notes, or there more than once: ${ref.text}`)
      if (boxes.some(box => box.sessionId)) throw new Error(`Already has a session: ${ref.text}`)
      boxes.forEach(box => taken.add(box))
    }
    // Chats that are over give up these boxes
    const others = links.flatMap(known => keepBoxes(known, ref => !findIn(ref, read).some(box => taken.has(box)), read) ?? [])
    const finished = others.filter(known => known.ticked || !chatOf(workspaceRoot, known.sessionId))
    const oldest = new Set(finished.slice(0, Math.max(0, finished.length - MAX_FINISHED)))
    const chat = chatOf(workspaceRoot, sessionId)
    return { links: [...others.filter(known => !oldest.has(known)), { id: randomUUID(), sessionId, boxes: refs, name: chat?.name, status: chat?.status }], result: null }
  })

/** Frees `box` and those below it. The chat keeps its other boxes. */
const unlink = (root: string, workspaceRoot: string, explorer: Explorer, { sessionId, box }: NoteTasksOperations['noteTasksUnlink']['request']): Promise<null> =>
  changeLinks(workspaceRoot, async links => {
    if (!box) return { links: links.filter(link => link.sessionId !== sessionId), result: null }
    const read = await readTaskNotes(explorer, root, readSettings(workspaceRoot))
    const freed = new Set(allBoxes(findIn(box, read)))
    const isFreed = (ref: BoxRef) => sameBox(ref, box) || findIn(ref, read).some(found => freed.has(found))
    return { links: links.flatMap(link => link.sessionId === sessionId ? keepBoxes(link, ref => !isFreed(ref), read) ?? [] : link), result: null }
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

/** Nearly no session is one: nothing else is read or written for the others. */
const isLinked = (workspaceRoot: string, sessionId: string) =>
  readLinks(workspaceRoot).some(link => link.sessionId === sessionId) && readSettings(workspaceRoot).enabled

/** Tick the boxes a session was started from. Never throws: `warn` hears what went wrong. */
export async function sessionDone(workspaceRoot: string, sessionId: string, warn: Warn): Promise<void> {
  try {
    if (!isLinked(workspaceRoot, sessionId)) return
    await changeLinks(workspaceRoot, async links => {
      const isWaiting = links.some(link => link.sessionId === sessionId && !link.ticked)
      return { links: isWaiting ? await tickSession(workspaceRoot, links, sessionId, warn) : links, result: null }
    })
  } catch (error) {
    warn(`[note-tasks] Could not tick the boxes of session ${sessionId}:`, error)
  }
}

/**
 * Its card was put in another column by hand. In Done the status says so too, for a session with boxes, and out of
 * Done it no longer does. A status that was set along with the column stays, also when it is the one it had: then the
 * board says `keepStatus`. Never throws.
 */
export async function cardMoved(workspaceRoot: string, sessionId: string, before: Chat, now: Chat, keepStatus: boolean, setStatus: SetStatus, warn: Warn): Promise<void> {
  try {
    if (!isLinked(workspaceRoot, sessionId)) return
    const next = !keepStatus && now.status === before.status ? statusWhenMoved(workspaceRoot, before, now.column) : null
    if (next) await setStatus(sessionId, next)
    if (now.column === 'done') await sessionDone(workspaceRoot, sessionId, warn)
  } catch (error) {
    warn(`[note-tasks] Could not change the status of session ${sessionId}:`, error)
  }
}

/** Its agent stopped, for whatever reason: now it is up to the user. `status`: what the session has. Never throws. */
export async function sessionStopped(workspaceRoot: string, sessionId: string, status: string | undefined, setStatus: SetStatus, warn: Warn): Promise<void> {
  try {
    if (!isLinked(workspaceRoot, sessionId)) return
    const next = statusWhenStopped(workspaceRoot, status)
    if (next) await setStatus(sessionId, next)
  } catch (error) {
    warn(`[note-tasks] Could not change the status of session ${sessionId}:`, error)
  }
}

async function tickSession(workspaceRoot: string, links: NoteTaskLink[], sessionId: string, warn: Warn): Promise<NoteTaskLink[]> {
  const root = workspaceFolder(workspaceRoot)?.path
  const explorer = root && new Explorer(root, workspaceRoot, trashFromShell)
  const settings = readSettings(workspaceRoot)
  const tick = async (boxes: BoxRef[]) => {
    if (!explorer) return boxes
    try {
      return (await tickBoxes(explorer, root, settings, boxes)).missing
    } catch (error) {
      warn('[note-tasks] Could not write to a note:', error)
      return boxes
    }
  }
  return tickPending(chatOf(workspaceRoot, sessionId), links, sessionId, tick, () => readTaskNotes(explorer as Explorer, root!, settings))
}
