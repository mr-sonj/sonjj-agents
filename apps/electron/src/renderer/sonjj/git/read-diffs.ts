import type { GitChange } from '@craft-agent/shared/sonjj/files/types'
import type { FilesApi } from '../files/api'

export interface FileDiff {
  path: string
  original: string
  modified: string
}

/** More than this only slows the app down */
const MAX_FILES = 50
const MAX_CHARS = 1_000_000
const AT_ONCE = 6

/** The diffs of as many files as can be shown together; without those that have no text, or may not be read. */
export async function readDiffs(api: FilesApi, changes: GitChange[]): Promise<FileDiff[]> {
  const files: FileDiff[] = []
  let chars = 0
  for (let i = 0; i < Math.min(changes.length, MAX_FILES) && chars < MAX_CHARS; i += AT_ONCE) {
    const found = await Promise.all(changes.slice(i, Math.min(i + AT_ONCE, MAX_FILES)).map(async ({ path }) => {
      const diff = await api('gitDiff', { path }).catch(() => null)
      return diff && !('unreadable' in diff) ? { path, ...diff } : null
    }))
    for (const file of found) {
      if (!file) continue
      const size = file.original.length + file.modified.length
      if (chars + size > MAX_CHARS) continue
      chars += size
      files.push(file)
    }
  }
  return files
}
