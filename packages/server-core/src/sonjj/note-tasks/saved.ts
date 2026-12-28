/** What is kept in the workspace's `note-tasks` folder: where to look for tasks, and which session a box belongs to. */

import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { BoxRef, NoteTasksSettings } from '@craft-agent/shared/sonjj/note-tasks/types'
import { atomicWriteFileSync } from '@craft-agent/shared/utils'
import { isWithin } from '../shared/trash'

export interface NoteTaskLink {
  id: string
  sessionId: string
  /** Those still to be ticked */
  boxes: BoxRef[]
  /** The session is done, but these boxes could not be ticked */
  notTicked?: true
}

type Name = 'settings' | 'links' | 'hidden'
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
  return { enabled: saved?.enabled === true, everywhere: saved?.everywhere !== false, folders: strings(saved?.folders), skip: strings(saved?.skip), follow: strings(saved?.follow) }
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
    folders: clean(root, value.folders), skip: clean(root, value.skip), follow: clean(root, value.follow),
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
    const { links, result } = await change(readLinks(workspaceRoot))
    writeJson(workspaceRoot, 'links', links)
    return result
  })
  changes.set(workspaceRoot, turn.catch(() => {}))
  return turn
}

/** Once the changes asked for so far are saved. */
export const changesSaved = async (workspaceRoot: string): Promise<void> => { await changes.get(workspaceRoot) }
