import * as React from 'react'
import type { FilesStore } from '../files/store'
import { useSelected } from '../files/use-files'
import { gitStore, keyOf, type Mark } from './store'

/** Brighter than the app's colors for text: on a light background those are too close to black to stand out in a list. */
export const MARKS: Record<Mark, { letter: string; color: string }> = {
  modified: { letter: 'M', color: 'text-[oklch(0.65_0.18_50)] dark:text-(--info)' },
  new: { letter: 'U', color: 'text-(--success)' },
  deleted: { letter: 'D', color: 'text-(--destructive)' },
  conflict: { letter: '!', color: 'text-(--destructive)' },
}

/** More rows than this only slow the app down */
export const MAX_ROWS = 300

/** Files often looks at the disk more than once in a row */
const SETTLE_MS = 50

/** For what is always on screen: asks again whenever the disk may have changed, and gives back how many files changed since the last commit. */
export function useChangedCount(files: FilesStore): number {
  const store = gitStore(files)
  const refreshes = useSelected(files, state => state.refreshes)
  const saves = useSelected(files, state => state.saves)
  React.useEffect(() => {
    const timer = setTimeout(() => void store.load(), SETTLE_MS)
    return () => clearTimeout(timer)
  }, [store, refreshes, saves])
  return useSelected(store, ({ status }) => status && status !== 'no-repository' ? status.changes.length : 0)
}

/** How a file or folder in the tree changed. */
export function useMark(files: FilesStore, path: string) {
  const key = keyOf(path)
  const mark = useSelected(gitStore(files), state => state.marks.get(key))
  return mark && MARKS[mark]
}
