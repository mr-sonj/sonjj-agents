/** What is kept in the workspace's `note-tasks` folder: where to look for tasks, and which session a box belongs to. */

import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { BoxRef, NoteTasksSettings } from '@craft-agent/shared/sonjj/note-tasks/types'
import { atomicWriteFileSync } from '@craft-agent/shared/utils'
import { isWithin } from '../shared/trash'
import type { OpenMark } from './boxes'

export interface NoteTaskLink {
  id: string
  sessionId: string
  boxes: BoxRef[]
  /** How the boxes were when last looked at: all ticked */
  ticked?: true
  /** The session is done, but these boxes could not be ticked */
  notTicked?: true
  /** Other notes in which its boxes were seen open, once they were gone from their own */
  movedTo?: string[]
  /** Of the chat when last looked at, to tell which one it was after it is deleted */
  name?: string
  status?: string
}

/** A box the user ticked in the list, to find it again when that was a mistake */
export interface TickedBox {
  box: BoxRef
  line: number
  /** Of its note, just after */
  version: string
  /** What was in the box before */
  mark: OpenMark
}

type Name = 'settings' | 'links' | 'hidden' | 'ticked'
const pathOf = (workspaceRoot: string, name: Name) => join(workspaceRoot, 'note-tasks', `${name}.json`)

function readJson(workspaceRoot: string, name: Name): unknown {
  const path = pathOf(workspaceRoot, name)
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
}

function writeJson(workspaceRoot: string, name: Name, value: unknown) {
  mkdirSync(join(workspaceRoot, 'note-tasks'), { recursive: true })
  atomicWriteFileSync(pathOf(workspaceRoot, name), `${JSON.stringify(value, null, 2)}\n`)
}

const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter(item => typeof item === 'string') : []

export function readSettings(workspaceRoot: string): NoteTasksSettings {
  const saved = readJson(workspaceRoot, 'settings') as Partial<NoteTasksSettings> | null
  return { enabled: saved?.enabled === true, everywhere: saved?.everywhere !== false, folders: strings(saved?.folders), skip: strings(saved?.skip) }
}

/** From the root, with `/` between folders. */
function clean(root: string, paths: unknown): string[] {
  const cleaned = strings(paths).map(path => path.trim()).filter(Boolean).map(path => {
    const absolute = isAbsolute(path) ? resolve(path) : resolve(root, path)
    if (!isWithin(absolute, root)) throw new Error(`Not in the working directory: ${path}`)
    return relative(root, absolute).split(sep).join('/') || '.'
  })
  return [...new Set(cleaned)]
}

export function saveSettings(workspaceRoot: string, root: string, value: NoteTasksSettings, home = homedir()): NoteTasksSettings {
  const settings = {
    enabled: value.enabled, everywhere: value.everywhere,
    folders: clean(root, value.folders), skip: clean(root, value.skip),
  }
  const whole = settings.folders.find(folder => isWithin(home, resolve(root, folder)))
  if (whole) throw new Error('The home folder is too large to look for tasks in')
  writeJson(workspaceRoot, 'settings', settings)
  return settings
}

export const sameBox = (a: BoxRef, b: BoxRef) => a.file === b.file && a.text === b.text && a.parents.join('\n') === b.parents.join('\n')

export const readHidden = (workspaceRoot: string): BoxRef[] => (readJson(workspaceRoot, 'hidden') ?? []) as BoxRef[]

/** Without those that are `isOut`, and with the `added` ones. */
export function saveHidden(workspaceRoot: string, isOut: (box: BoxRef) => boolean, added: BoxRef[]) {
  writeJson(workspaceRoot, 'hidden', [...readHidden(workspaceRoot).filter(box => !isOut(box)), ...added])
}

const MAX_TICKED = 50

/** Latest first. Only a help for the user: when it cannot be understood, it starts again. */
export function readTicked(workspaceRoot: string): TickedBox[] {
  try {
    const saved = readJson(workspaceRoot, 'ticked')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

export const saveTicked = (workspaceRoot: string, ticked: TickedBox[]) => writeJson(workspaceRoot, 'ticked', ticked.slice(0, MAX_TICKED))

/** Empty when there are none yet. Throws when the file cannot be understood, for nobody to write over it. */
export function readLinks(workspaceRoot: string): NoteTaskLink[] {
  const saved = readJson(workspaceRoot, 'links')
  if (saved === null) return []
  if (!Array.isArray(saved)) throw new Error('note-tasks/links.json is not a list')
  return saved as NoteTaskLink[]
}

const changes = new Map<string, Promise<unknown>>()

/** One at a time in a workspace: the next change starts from what this one saved. */
export function changeLinks<T>(workspaceRoot: string, change: (links: NoteTaskLink[]) => Promise<{ links: NoteTaskLink[]; result: T }>): Promise<T> {
  const turn = (changes.get(workspaceRoot) ?? Promise.resolve()).then(async () => {
    const saved = readLinks(workspaceRoot)
    const { links, result } = await change(saved)
    if (links !== saved) writeJson(workspaceRoot, 'links', links)
    return result
  })
  changes.set(workspaceRoot, turn.catch(() => {}))
  return turn
}
