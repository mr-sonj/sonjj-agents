/** The folder tags above the chat box: which ones, in what order, under what name. */

import type { FolderSuggestions } from '@craft-agent/shared/protocol'

const MAX_LIKELY = 3

export interface FolderTag {
  path: string
  kind: 'likely' | 'recent' | 'root'
  label: string
  selected: boolean
}

// Paths are the server's: either separator, whatever this machine uses
const partsOf = (path: string) => path.split(/[\\/]/).filter(Boolean)
const samePath = (a: string | null | undefined, b: string) => !!a && a.replace(/[\\/]+$/, '') === b.replace(/[\\/]+$/, '')

export const folderName = (path: string): string => partsOf(path).at(-1) ?? path

/** The folders found for the message: the automatic one first when the model's ranking lacks it (a path or a task folder decided). */
export function likelyFolders({ auto, likely, root }: FolderSuggestions): string[] {
  const missing = auto && !samePath(auto, root) && !likely.some(path => samePath(path, auto))
  return (missing ? [auto, ...likely] : likely).slice(0, MAX_LIKELY)
}

export function folderTags(suggestions: FolderSuggestions, workingDirectory: string | undefined): FolderTag[] {
  const { mode, root, auto, recent } = suggestions
  const current = mode === 'auto' ? auto : workingDirectory
  const likely = likelyFolders(suggestions)
  const tags: Omit<FolderTag, 'label' | 'selected'>[] = [
    ...likely.map(path => ({ path, kind: 'likely' as const })),
    ...recent.filter(path => !likely.some(other => samePath(other, path))).map(path => ({ path, kind: 'recent' as const })),
  ]
  const isAtRoot = samePath(current, root)
  if (mode === 'auto' ? auto && !isAtRoot : isAtRoot) tags.push({ path: root, kind: 'root' })

  return tags.map(tag => {
    const name = folderName(tag.path)
    const isShared = tags.some(other => other !== tag && folderName(other.path) === name)
    return { ...tag, label: isShared ? partsOf(tag.path).slice(-2).join('/') : name, selected: samePath(current, tag.path) }
  })
}
