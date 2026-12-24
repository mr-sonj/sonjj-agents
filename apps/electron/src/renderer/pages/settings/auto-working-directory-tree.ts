/**
 * The folders auto working directory found, as a tree for the settings card: each folder right
 * below the nearest listed folder holding it, indented by how many listed folders hold it.
 */

export interface FolderTreeRow<T extends { path: string }> {
  item: T
  /** How many listed folders hold this one */
  depth: number
  /** Its path below the nearest listed folder holding it, or its whole path when none does */
  label: string
}

/** Compares paths segment by segment, so `a/b/c` comes right after `a/b` and before `a/b-x`. */
function comparePaths(a: string, b: string): number {
  const left = a.split('/')
  const right = b.split('/')
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i]! < right[i]!) return -1
    if (left[i]! > right[i]!) return 1
  }
  return left.length - right.length
}

/** `items` (paths below the root, with `/`) in tree order, each with its depth and its label below its parent. */
export function toFolderTree<T extends { path: string }>(items: readonly T[]): FolderTreeRow<T>[] {
  const sorted = [...items].sort((a, b) => comparePaths(a.path, b.path))
  return sorted.map(item => {
    const holders = sorted.filter(other => item.path.startsWith(`${other.path}/`))
    const parent = holders.reduce<T | undefined>((nearest, other) => (!nearest || other.path.length > nearest.path.length ? other : nearest), undefined)
    return { item, depth: holders.length, label: parent ? item.path.slice(parent.path.length + 1) : item.path }
  })
}
