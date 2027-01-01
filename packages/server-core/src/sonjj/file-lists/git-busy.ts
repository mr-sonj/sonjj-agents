/** Whether Git is in the middle of something in the repository a file is in. */

import { readFile, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

const SIGNS = ['index.lock', 'rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']

const isThere = (path: string) => stat(path).then(() => true, () => false)

/** In a worktree `.git` is a file that names the folder */
async function gitFolder(file: string): Promise<string | null> {
  for (let folder = dirname(file); ; folder = dirname(folder)) {
    const git = join(folder, '.git')
    const stats = await stat(git).catch(() => null)
    if (stats?.isDirectory()) return git
    if (stats) {
      const named = /^gitdir: *(.+)/.exec(await readFile(git, 'utf8').catch(() => ''))?.[1]
      return named ? resolve(folder, named.trim()) : null
    }
    if (folder === dirname(folder)) return null
  }
}

export async function isGitBusy(file: string): Promise<boolean> {
  const git = await gitFolder(file)
  return git !== null && (await Promise.all(SIGNS.map(sign => isThere(join(git, sign))))).includes(true)
}
