/** Pictures put into a note: where they go, and under which name. */

import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, normalize } from 'node:path'
import { isWithin } from '../shared/trash'

/** A message to a server run by Bun may be 16 MB, and base64 takes a third more */
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024

const isFolder = (path: string) => stat(path).then(stats => stats.isDirectory(), () => false)

/** What Obsidian is set to, when the note is in one of its vaults and that was changed. */
async function vaultSetting(folder: string, note: string): Promise<string | null> {
  try {
    const { attachmentFolderPath: path } = JSON.parse(await readFile(join(folder, '.obsidian/app.json'), 'utf8'))
    if (typeof path !== 'string' || !path) return null
    return /^\.($|\/)/.test(path) ? join(dirname(note), path) : join(folder, path)
  } catch {
    return null
  }
}

/** As Obsidian does it, else the nearest `assets` from the note up to the root, else a new one next to the note. */
export async function pictureFolder(root: string, note: string): Promise<string> {
  const above: string[] = []
  for (let folder = dirname(note); isWithin(folder, root); folder = dirname(folder)) {
    above.push(folder)
    if (folder === dirname(folder)) break
  }
  for (const folder of above) {
    const set = await vaultSetting(folder, note)
    if (set) {
      const clean = normalize(set).replace(/(?<=.)[\\/]+$/, '')
      if (isWithin(clean, root)) return clean
    }
  }
  for (const folder of above) if (await isFolder(join(folder, 'assets'))) return join(folder, 'assets')
  return join(dirname(note), 'assets')
}

/** Writes it under a name that is still free, and gives back its path. */
export async function savePicture(folder: string, name: string, bytes: Uint8Array): Promise<string> {
  await mkdir(folder, { recursive: true })
  // Without what cannot stand in a file name everywhere, or in `[[ ]]`
  const clean = name.replace(/[\\/:*?"<>|[\]#^\x00-\x1f]+/g, '-').replace(/^\.+/, '').trim()
  const extension = extname(clean)
  const stem = clean.slice(0, clean.length - extension.length) || 'picture'
  for (let i = 0; ; i++) {
    const path = join(folder, `${stem}${i ? ` ${i}` : ''}${extension}`)
    try {
      await writeFile(path, bytes, { flag: 'wx' })
      return path
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}
