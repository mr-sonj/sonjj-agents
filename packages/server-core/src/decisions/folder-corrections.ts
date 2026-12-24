/**
 * Where auto working directory got it wrong: one line in `~/.craft-agent/logs/auto-working-directory.jsonl`
 * each time the user moves a chat to another folder after the router placed it (or left it at the
 * root). Folders and the session id only, never the message.
 */

import { appendFile, mkdir } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { defaultDecisionsLogPath } from '@craft-agent/shared/decisions'
import { isSameDirectory, isWithin, resolveHomePath, type CwdRoute } from './cwd-router'

/** What the router did with a chat's first message, kept until the user picks another folder. */
export interface RoutedFolder {
  route: CwdRoute
  root: string
  /** The folder the chat was in once the router was done. */
  folder: string
}

export interface FolderCorrection {
  t: string
  sessionId: string
  /** Folders below the root (`(root)` for the root itself; a folder outside it in full). */
  auto: string
  user: string
  /** User messages so far: a move after many is more likely a new subject than a wrong pick. */
  userMessages: number
  /** Moved before the message was sent, away from the folder shown for its draft. */
  stage?: 'draft'
  reason: CwdRoute['reason']
  via?: CwdRoute['via']
  rule?: CwdRoute['rule']
  confidence?: number
}

/** Next to decisions.jsonl (a temp folder under `bun test`). */
export const folderCorrectionsPath = () => join(dirname(defaultDecisionsLogPath()), 'auto-working-directory.jsonl')

/** The correction `picked` makes to what the router did; `null` when it is the same folder. */
export function folderCorrection(routed: RoutedFolder, picked: string, session: { id: string; userMessages: number; stage?: 'draft' }): FolderCorrection | null {
  if (isSameDirectory(picked, routed.folder)) return null
  const { route } = routed
  const root = resolveHomePath(routed.root)
  const name = (path: string) => isSameDirectory(path, root) ? '(root)' : isWithin(root, path) ? relative(root, path).split(sep).join('/') : path
  return {
    t: new Date().toISOString(),
    sessionId: session.id,
    auto: name(routed.folder),
    user: name(picked),
    userMessages: session.userMessages,
    ...(session.stage ? { stage: session.stage } : {}),
    reason: route.reason,
    via: route.via,
    rule: route.rule,
    confidence: route.confidence,
  }
}

export async function appendFolderCorrection(correction: FolderCorrection, path = folderCorrectionsPath()): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await appendFile(path, `${JSON.stringify(correction)}\n`, 'utf-8')
}
