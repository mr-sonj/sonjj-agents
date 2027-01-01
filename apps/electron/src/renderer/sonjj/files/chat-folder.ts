/** Where in the tree the folder of a chat is. */

import { findFolder } from './open-in-tab'
import { isSamePath, namesBelow, tidyPath } from './paths'
import type { FilesStore } from './store'

/** The path as the tree has it; null when it is not in there. Fails when that could not be found out. */
export async function chatFolderIn(store: FilesStore, root: string, folder: string): Promise<string | null> {
  return isSamePath(tidyPath(folder), tidyPath(root)) ? root : findFolder(store, folder)
}

/** Whether the folder would be in the tree if it were there: then it is gone, or left out of the tree, and not elsewhere. */
export const belongsIn = (root: string, folder: string) => namesBelow(tidyPath(folder), root) !== null

/** The folders between the top of the tree and this one, to tell one `docs` from another. */
export const foldersAbove = (path: string, root: string) => namesBelow(path, root)?.slice(0, -1).join('/') ?? ''
