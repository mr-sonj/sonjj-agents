/** Writing a file so that it always has either its old text or its new one, whatever goes wrong halfway. */

import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access, copyFile, open, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

/** Files being written, never listed */
export const TEMPORARY = '.sonjj-save-'

/** With its permissions. On macOS copyFile would drop Finder tags and the date the file was made. */
const copy = async (from: string, to: string) => {
  if (process.platform === 'darwin') await promisify(execFile)('/bin/cp', ['-p', from, to])
  else await copyFile(from, to)
}

/** `path` must not be a link. False, with nothing written, when `mayReplace` says no at the last moment. */
export async function replaceFile(path: string, text: string, mayReplace: () => Promise<boolean>): Promise<boolean> {
  const links = await stat(path).then(stats => stats.nlink, () => 0)
  if (links > 0) await access(path, constants.W_OK)
  const folder = dirname(path)
  const folderWritable = await access(folder, constants.W_OK).then(() => true, () => false)
  // Another name of the same file would keep the old text; without rights on the folder nothing can be put next to it
  if (links > 1 || (links === 1 && !folderWritable)) {
    if (!await mayReplace()) return false
    await writeFile(path, text, 'utf8')
    return true
  }

  const temporary = join(folder, `${TEMPORARY}${randomUUID()}`)
  try {
    if (links > 0) await copy(path, temporary)
    const file = await open(temporary, 'w')
    try {
      await file.writeFile(text, 'utf8')
      await file.sync()
    } finally {
      await file.close()
    }
    if (!await mayReplace()) return false
    await rename(temporary, path)
    return true
  } finally {
    // Not there any more once renamed
    await rm(temporary, { force: true })
  }
}
