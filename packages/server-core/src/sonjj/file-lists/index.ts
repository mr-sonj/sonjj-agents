/** Lists of notes in the workspaces' folders, kept up to date while the app or server runs. */

import { homedir } from 'node:os'
import { getWorkspaces } from '@craft-agent/shared/config'
import { whyLeaveAlone } from '@craft-agent/shared/sonjj/team/guard'
import type { PlatformServices } from '../../runtime/platform'
import { Explorer, workspaceFolder } from '../files/operations'
import { isWithin, trashFromShell } from '../shared/trash'
import { savedFile } from '../team'
import { FileLists } from './lists'

/** Notes with a list, and the files in them */
const CHECK_MS = 3000
/** Every note, for lists that another program put there. What the app saves is known at once. */
const REFRESH_MS = 60_000
/** On a slow disk or in a huge folder, looking takes at most this part of the time */
const SHARE = 100

let started = false
let lists = new Map<string, FileLists>()

/** After Files saved a note */
export function listSaved(path: string, text: string): void {
  for (const [root, list] of lists) if (isWithin(path, root)) list.saved(path, text)
}

export function openFileLists({ logger }: PlatformServices): void {
  if (started) return
  started = true
  const reported = new Set<string>()
  /** Once: it is tried again every few seconds */
  const report = (what: string, error: unknown) => {
    const key = `${what}: ${error instanceof Error ? error.message : error}`
    if (reported.has(key)) return
    reported.add(key)
    logger.error(`[file-lists] ${what}`, error)
  }
  const refresh = async () => {
    const current = new Map<string, FileLists>()
    for (const { rootPath, remoteServer } of getWorkspaces()) {
      const root = remoteServer ? null : workspaceFolder(rootPath)?.path
      // The home folder is not a set of notes
      if (!root || current.has(root) || isWithin(homedir(), root)) continue
      current.set(root, lists.get(root) ?? new FileLists(root, new Explorer(root, rootPath, trashFromShell), { refused: whyLeaveAlone, written: savedFile, failed: report }))
    }
    lists = current
    for (const [root, list] of current) await list.refresh().catch(error => report(root, error))
  }
  const check = async () => {
    for (const [root, list] of lists) await list.check().catch(error => report(root, error))
  }
  let refreshAt = 0
  const next = (wait: number) => {
    setTimeout(async () => {
      const start = Date.now()
      const isFull = start >= refreshAt
      await (isFull ? refresh() : check()).catch(error => report('workspaces', error))
      const took = Date.now() - start
      if (isFull) refreshAt = Date.now() + Math.max(REFRESH_MS, took * SHARE)
      next(isFull ? CHECK_MS : Math.max(CHECK_MS, took * SHARE))
    }, wait).unref?.()
  }
  next(CHECK_MS)
}
