/** Every file in the root, for finding them by name. */

import { readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isWithin } from '../shared/trash'
import { TEMPORARY } from './replace-file'

/** Never listed, nor searched */
export const SKIPPED = new Set(['.git', 'node_modules', '.DS_Store'])

/** Folders looked in before giving up */
const MAX_FOLDERS = 5000

/** `partial`: there are more folders than were looked in */
export interface Walked { files: string[]; partial: boolean }

/**
 * Paths from the root, as `/folder/file`, those closest to it first. Names starting with a dot are left out unless in `shown`.
 * Links to folders are followed, each place once, and not back into the root.
 */
export const walk = async (root: string, shown?: string[], home?: string): Promise<string[]> => (await walkAll(root, shown, home)).files

/** The same, saying whether that is all of them. */
export async function walkAll(root: string, shown: string[] = [], home = homedir()): Promise<Walked> {
  const visible = new Set(shown)
  // Data of other apps, tens of thousands of folders
  const library = join(home, 'Library')
  const realRoot = await realpath(root).catch(() => root)
  const linked: string[] = []
  const files: string[] = []

  /** What a link leads to. A folder counts only when it has not been looked in yet. */
  const follow = async (path: string): Promise<'file' | 'folder' | null> => {
    const [stats, real] = await Promise.all([stat(path).catch(() => null), realpath(path).catch(() => null)])
    if (!stats || !real) return null
    if (stats.isFile()) return 'file'
    if (!stats.isDirectory() || [realRoot, ...linked].some(seen => isWithin(real, seen) || isWithin(seen, real))) return null
    linked.push(real)
    return 'folder'
  }

  let folders = ['']
  let looked = 0
  let partial = false
  while (folders.length > 0 && looked < MAX_FOLDERS) {
    const level = folders.slice(0, MAX_FOLDERS - looked)
    looked += level.length
    partial = level.length < folders.length
    const listed = await Promise.all(level.map(async folder => ({
      folder,
      items: await readdir(join(root, folder), { withFileTypes: true }).catch(() => []),
    })))
    folders = []
    for (const { folder, items } of listed) {
      for (const item of items) {
        if (SKIPPED.has(item.name) || item.name.startsWith(TEMPORARY) || (item.name.startsWith('.') && !visible.has(item.name))) continue
        const path = `${folder}/${item.name}`
        if (join(root, path) === library) continue
        const kind = item.isSymbolicLink() ? await follow(join(root, path)) : item.isDirectory() ? 'folder' : item.isFile() ? 'file' : null
        if (kind === 'folder') folders.push(path)
        else if (kind === 'file') files.push(path)
      }
    }
  }
  return { files, partial: partial || folders.length > 0 }
}
