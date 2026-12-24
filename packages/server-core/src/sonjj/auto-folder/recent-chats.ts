/** What the user's latest chats say about folders: context for the router, and folders to offer again. */

import { relative, resolve, sep } from 'node:path'
import { isWithin, type RecentChat } from '../../decisions/cwd-router'

const MAX_RECENT_CHATS = 20
const TITLE_MAX_CHARS = 80
export const MAX_RECENT_FOLDERS = 3

export interface ChatRecord {
  title?: string
  workingDirectory?: string
  lastActivityAt: number
}

const newestFirst = (chats: readonly ChatRecord[]) => [...chats].sort((a, b) => b.lastActivityAt - a.lastActivityAt)

function ageOf(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`
}

/** The latest titled chats inside `root`, with their folder below it: never an absolute path. */
export function recentChats(chats: readonly ChatRecord[], root: string, now: number): RecentChat[] {
  const top = resolve(root)
  const recent: RecentChat[] = []
  for (const chat of newestFirst(chats)) {
    if (recent.length === MAX_RECENT_CHATS) break
    const title = chat.title?.replace(/\s+/g, ' ').trim()
    if (!title || !chat.workingDirectory || !isWithin(top, resolve(chat.workingDirectory))) continue
    recent.push({
      title: title.length > TITLE_MAX_CHARS ? `${title.slice(0, TITLE_MAX_CHARS)}…` : title,
      folder: relative(top, resolve(chat.workingDirectory)).split(sep).join('/') || '(root)',
      ago: ageOf(now - chat.lastActivityAt),
    })
  }
  return recent
}

/** The folders below `root` the latest chats worked in, each once. */
export function recentFolders(chats: readonly ChatRecord[], root: string, isValid: (path: string) => boolean): string[] {
  const top = resolve(root)
  const folders: string[] = []
  for (const chat of newestFirst(chats)) {
    if (folders.length === MAX_RECENT_FOLDERS) break
    if (!chat.workingDirectory) continue
    const path = resolve(chat.workingDirectory)
    if (path === top || !isWithin(top, path) || folders.includes(path) || !isValid(path)) continue
    folders.push(path)
  }
  return folders
}
