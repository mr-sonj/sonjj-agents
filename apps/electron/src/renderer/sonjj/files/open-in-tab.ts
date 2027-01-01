import { classifyFile } from '@craft-agent/ui/file-classification'
import type { FileEntry } from '@craft-agent/shared/sonjj/files/types'
import { hasBrowser, isWebPage, openInBrowser } from '@/sonjj/open-in-browser'
import { isAbsolutePath, isSamePath, namesBelow, tidyPath } from './paths'
import { getShownStore, showShownTree, workspaceOf, type FilesStore } from './store'

/** Null when a dialog, such as a full-screen preview, covers the tabs. */
const uncoveredStore = () => document.querySelector('[role="dialog"]') ? null : getShownStore()

type Place = Pick<FileEntry, 'path' | 'kind'>

/**
 * What a path leads to, spelled as in the tree; null when it is not there. `folder`: what a relative path starts from,
 * else the top of the tree. The paths are of the computer the files are on, and so is the home folder of `~`.
 */
async function find(store: FilesStore, path: string, folder?: string): Promise<{ place: Place; root: string } | null> {
  const root = await store.api('root', {})
  if (!root) return null
  const isHome = /^~(?=[\\/]|$)/.test(path)
  const whole = tidyPath(isHome ? await window.electronAPI.getServerHomeDir() + path.slice(1) : isAbsolutePath(path) ? path : `${(folder || root.path).replace(/[\\/]+$/, '')}/${path}`)
  const names = namesBelow(whole, root.path)
  if (!names) return null
  const place = await findListed(store, root, names) ?? await findUnlisted(store, root.path, whole)
  return place && { place, root: root.path }
}

/** Down the tree, name by name. A disk that does not mind case lists every folder as it was asked for, so all are asked at once. */
async function findListed(store: FilesStore, root: Place, names: string[]): Promise<Place | null> {
  const list = (path: string) => store.api('list', { path }).catch(() => null)
  const separator = root.path.includes('\\') ? '\\' : '/'
  const below = (folder: string, name: string) => `${folder.replace(/[\\/]$/, '')}${separator}${name}`
  const asked = names.map((_, i) => names.slice(0, i).reduce(below, root.path))
  const lists = asked.map(list)
  let place = root
  for (const [i, name] of names.entries()) {
    if (place.kind !== 'folder') return null
    // Else, as on Linux, only by the name it has there
    const entries = await lists[i] ?? (place.path === asked[i] ? null : await list(place.path))
    const entry = entries?.find(entry => entry.name === name) ?? entries?.find(entry => isSamePath(entry.name, name))
    if (!entry) return null
    place = { path: below(place.path, entry.name), kind: entry.kind }
  }
  return place
}

/** A file in a folder the tree leaves out, such as `node_modules`. */
async function findUnlisted(store: FilesStore, root: string, path: string): Promise<Place | null> {
  const found = await store.api('resolveLink', { from: root, target: path, byPath: true })
  // For "work" it also finds "work.md"
  return found && isSamePath(found, path) ? { path: found, kind: 'file' } : null
}

/** The folder a chat works in, spelled as in the tree; null when it is not there. Fails when that could not be found out. */
export async function findFolder(store: FilesStore, path: string): Promise<string | null> {
  const found = await find(store, path)
  return found?.place.kind === 'folder' ? found.place.path : null
}

/** The path of a file or folder in the tree, from what an agent in `folder` calls it. */
export async function findInTree(path: string, folder?: string): Promise<string | null> {
  const store = uncoveredStore()
  return store && find(store, path, folder).then(found => found?.place.path ?? null, () => null)
}

/** Open a file from elsewhere in the app in a tab. False when it is not text in the tree, or could not be seen there. */
export async function openInTab(path: string): Promise<boolean> {
  const store = uncoveredStore()
  const { type } = classifyFile(path)
  if (!store || type === 'image' || type === 'pdf') return false
  try {
    const found = await find(store, path)
    return found?.place.kind === 'file' && await store.open(found.place.path)
  } catch {
    return false
  }
}

/**
 * Follow a link in the chat to a file or folder in the tree. False when it leads elsewhere, or to a file that
 * other apps are for. A web page opens in the built-in browser, also one an agent made in the folder of its chat.
 */
export async function openLink(path: string, line: number | undefined, preview: (picture: { type: 'image' | 'pdf'; filePath: string }) => void): Promise<boolean> {
  const store = uncoveredStore()
  if (!store) return false
  try {
    if (isWebPage(path)) {
      if (!hasBrowser()) return false
      const inTree = await find(store, path).catch(() => null)
      // The browser would open for the workspace shown by now
      if (getShownStore() !== store) return true
      if (inTree?.place.kind !== 'folder') {
        // The browser would look for "docs/page.html" on the internet
        if (!inTree && !isAbsolutePath(path) && !path.startsWith('~')) return false
        await openInBrowser(inTree?.place.path ?? path, workspaceOf(store))
        return true
      }
    }
    const found = await find(store, path)
    // Another workspace by now, which this link says nothing about
    if (getShownStore() !== store) return true
    if (!found) return false
    const { place, root } = found
    if (place.kind === 'folder') {
      store.reveal(place.path, root)
      showShownTree()
      return true
    }
    const { type } = classifyFile(place.path)
    if (type === 'image' || type === 'pdf') {
      preview({ type, filePath: place.path })
      return true
    }
    if (!await store.open(place.path)) return false
    if (line) store.state.tabs.find(tab => tab.state.path === place.path)?.goTo({ line, column: 0, length: 0 })
    return true
  } catch {
    return false
  }
}
