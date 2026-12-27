/** Moving things to the trash, never deleting them for good. */

import { execFile } from 'node:child_process'
import { isAbsolute, relative, sep } from 'node:path'
import { promisify } from 'node:util'

export type MoveToTrash = (path: string) => Promise<void>

/** `path` is `folder` or in it. */
export function isWithin(path: string, folder: string): boolean {
  const below = relative(folder, path)
  return below === '' || (below !== '..' && !below.startsWith(`..${sep}`) && !isAbsolute(below))
}

/** For a server without a desktop. */
export const trashFromShell: MoveToTrash = async path => {
  const run = promisify(execFile)
  if (process.platform === 'darwin') await run('/usr/bin/trash', ['-s', path])
  else if (process.platform === 'linux') await run('gio', ['trash', '--', path])
  else throw new Error('This server cannot move files to the trash')
}
