/** Reading files of a workspace for the built-in browser, which runs on the computer the user sits at. */

import { open, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, normalize, relative, sep } from 'node:path'
import { validateFilePath } from '@craft-agent/server-core/handlers'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'
import type { OpenInBrowserOperations, OpenInBrowserRequest, OpenInBrowserResult, PageProblem } from '@craft-agent/shared/sonjj/open-in-browser/types'
import { MAX_PART } from '@craft-agent/shared/sonjj/open-in-browser/types'
import { listProjectContentFolders, realPath } from '@craft-agent/shared/sonjj/project-folders'
import { workspaceFolder } from '../files/operations'
import { isWithin } from '../shared/trash'

interface PageWorkspace { id: string; rootPath: string }
interface Chats {
  getSessions(workspaceId: string): Array<{ workingDirectory?: string }>
  /** They come from disk after the app has started */
  waitForSessionsLoaded(): Promise<void>
}

export const isOpenInBrowserRequest = (request: { op: string }): request is OpenInBrowserRequest =>
  request.op === 'pageOpen' || request.op === 'pageRead'

export function runOpenInBrowser(workspace: PageWorkspace, chats: Chats, request: OpenInBrowserRequest): Promise<OpenInBrowserResult> {
  return request.op === 'pageOpen' ? openPage(workspace, chats, request.path) : readPart(workspace, chats, request)
}

const withHome = (path: string) => path.replace(/^~(?=$|[\\/])/, () => homedir())

const mainFolder = (workspace: PageWorkspace) => {
  const folder = workspaceFolder(workspace.rootPath)
  return folder ? [folder.path] : []
}

/**
 * Those besides the workspace's own. The widest first, for a page to have what is beside its folder whichever chat works in
 * there, but one with the whole home folder in it last.
 */
async function otherFolders(workspace: PageWorkspace, chats: Chats): Promise<string[]> {
  await chats.waitForSessionsLoaded()
  const others = [
    ...listProjectContentFolders(workspace.rootPath),
    ...chats.getSessions(workspace.id).map(chat => chat.workingDirectory),
  ].filter(folder => !!folder).map(folder => normalize(withHome(folder!))).filter(isAbsolute)
  const holdsHome = (folder: string) => Number(isWithin(homedir(), folder))
  others.sort((a, b) => holdsHome(a) - holdsHome(b) || a.length - b.length)
  return [...new Set(others)]
}

/** What an agent made for one chat, in the folder of that chat: no page sees those of the others. */
function chatFolder(workspace: PageWorkspace, path: string): string | null {
  const all = join(workspace.rootPath, 'sessions')
  const [chat, ...below] = relative(all, path).split(sep)
  return isWithin(path, all) && chat && below.length > 0 ? join(all, chat) : null
}

/** The folder a page would be served from. A path may be written with its links followed, as `/private/tmp`. */
async function rootOf(workspace: PageWorkspace, chats: Chats, path: string): Promise<string | null> {
  return chatFolder(workspace, path) ?? findFolder(workspace, chats, folder => isWithin(path, folder))
}

async function findFolder(workspace: PageWorkspace, chats: Chats, fits: (folder: string) => boolean): Promise<string | null> {
  const find = (folders: string[]) => folders.flatMap(folder => [folder, realPath(folder)]).find(fits) ?? null
  // The others take reading every project and chat, and a page asks for many files
  return find(mainFolder(workspace)) ?? find(await otherFolders(workspace, chats))
}

/** Whether pages may still be served from there. */
const isRoot = async (workspace: PageWorkspace, chats: Chats, root: string) =>
  chatFolder(workspace, join(root, 'any')) === root || await findFolder(workspace, chats, folder => folder === root) !== null

/** The app's data holds keys, tokens and every chat. A page sees of it only the folder of the one chat or project it is in. */
function isAppData(workspace: PageWorkspace, root: string, real: string): boolean {
  const data = realPath(CONFIG_DIR)
  const at = realPath(root)
  const chat = chatFolder({ ...workspace, rootPath: realPath(workspace.rootPath) }, real)
  if (chat) return !isWithin(at, chat)
  if (!isWithin(real, data)) return false
  const [workspaces, name, kind, item, ...below] = relative(data, real).split(sep)
  const isOne = workspaces === 'workspaces' && (kind === 'sessions' || kind === 'projects') && !!item && below.length > 0
  return !isOne || !isWithin(at, join(data, workspaces, name!, kind, item))
}

async function problemWith(workspace: PageWorkspace, root: string, path: string): Promise<PageProblem | null> {
  if (!isWithin(path, root)) return 'outside'
  const real = await realpath(path).catch(() => null)
  if (!real) return 'missing'
  if (isAppData(workspace, root, real)) return 'secret'
  try {
    // A link may lead out of the root, as in the file explorer: only the rules on secret files are left to check
    await validateFilePath(path, [dirname(real)])
    await validateFilePath(real, [dirname(real)])
    return null
  } catch {
    return 'secret'
  }
}

async function openPage(workspace: PageWorkspace, chats: Chats, wanted: string): Promise<OpenInBrowserOperations['pageOpen']['result']> {
  const path = normalize(withHome(wanted))
  const root = isAbsolute(path) ? await rootOf(workspace, chats, path) : null
  const refuse = async (problem: PageProblem) =>
    ({ problem, folders: problem === 'outside' ? [...new Set([...mainFolder(workspace), ...await otherFolders(workspace, chats)])] : [] })
  if (!root) return refuse('outside')
  const problem = await problemWith(workspace, root, path)
  if (problem) return refuse(problem)
  let file = path
  if ((await stat(path)).isDirectory()) {
    file = join(path, 'index.html')
    const inside = await problemWith(workspace, root, file)
    if (inside) return refuse(inside === 'missing' ? 'no-index' : inside)
  }
  if (!(await stat(file)).isFile()) return refuse('missing')
  return { page: { root, file: relative(root, file).split(sep).join('/') } }
}

/** `/assets/a.js` is looked for in the root, then in the folder of the page and those above it. */
function placesOf(file: string, folder: string): string[] {
  const names = folder.split('/').filter(Boolean)
  const above = names.map((_, i) => names.slice(0, names.length - i).join('/'))
  return [file, ...above.map(place => `${place}/${file}`)]
}

async function readPart(
  workspace: PageWorkspace, chats: Chats,
  { root, file, folder, offset, length }: OpenInBrowserOperations['pageRead']['request'],
): Promise<OpenInBrowserOperations['pageRead']['result']> {
  // Asked again with every part: the folder may have been taken from the workspace since
  if (!await isRoot(workspace, chats, root)) return { problem: 'outside' }
  let first: PageProblem | null = null
  for (const place of placesOf(file, folder)) {
    const path = join(root, place)
    const problem = await problemWith(workspace, root, path)
    if (problem) {
      first ??= problem
      if (problem === 'missing') continue
      return { problem }
    }
    const found = await stat(path)
    if (found.isDirectory()) {
      if (await problemWith(workspace, root, join(path, 'index.html')) === null) return { isFolder: true }
      first ??= 'no-index'
      continue
    }
    // Opening a pipe would wait for someone to write to it, and hold up the reading of other files
    if (!found.isFile()) return { problem: 'missing' }
    const handle = await open(path, 'r')
    try {
      const stats = await handle.stat()
      const bytes = new Uint8Array(Math.max(0, Math.min(length, MAX_PART, stats.size - offset)))
      let filled = 0
      while (filled < bytes.length) {
        const { bytesRead } = await handle.read(bytes, filled, bytes.length - filled, offset + filled)
        if (bytesRead === 0) break
        filled += bytesRead
      }
      return { file: place, size: stats.size, version: `${stats.mtimeMs}-${stats.size}`, bytes: bytes.subarray(0, filled) }
    } finally {
      await handle.close()
    }
  }
  return { problem: first ?? 'missing' }
}
