/** What the file explorer can do. Everything stays in the root; links in it are followed, wherever they lead. */

import { constants, statSync, type Stats } from 'node:fs'
import { access, lstat, mkdir, readdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, normalize, resolve } from 'node:path'
import { validateFilePath } from '@craft-agent/server-core/handlers'
import { getWorkspaces } from '@craft-agent/shared/config'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'
import type { FileContent, FileEntry, FileOperations, FilesRequest, FilesResult, FileVersion, GitRequest, TextSearchResult, WriteResult } from '@craft-agent/shared/sonjj/files/types'
import type { NoteTasksRequest } from '@craft-agent/shared/sonjj/note-tasks/types'
import type { OpenInBrowserRequest } from '@craft-agent/shared/sonjj/open-in-browser/types'
import { realPath } from '@craft-agent/shared/sonjj/project-folders'
import { loadWorkspaceConfig } from '@craft-agent/shared/workspaces'
import { foldersInUse } from '../project-folders'
import { noteProperties } from '../file-lists/note-properties'
import { sharedFolders } from '../team'
import { isWithin, type MoveToTrash } from '../shared/trash'
import { MAX_PICTURE_BYTES, pictureFolder, savePicture } from './attach'
import { findBacklinks } from './backlinks'
import { noteGraph } from './graph'
import { replaceFile, TEMPORARY } from './replace-file'
import { belowRoot, comparable, resolveLink, resolvePath } from './resolve-link'
import { searchFiles } from './search'
import { searchText } from './search-text'
import { fillTemplate, listTemplates, parseNow } from './templates'
import { linkChanges, type NoteChange } from './update-links'
import { SKIPPED, walk, walkAll } from './walk'

export const MAX_BYTES = 2 * 1024 * 1024

/** The workspace's working directory, when it has one that is there. */
export function workspaceFolder(workspaceRoot: string): FileEntry | null {
  const path = loadWorkspaceConfig(workspaceRoot)?.defaults?.workingDirectory?.replace(/^~(?=$|[\\/])/, () => homedir())
  if (!path || !isAbsolute(path) || !statSync(path, { throwIfNoEntry: false })?.isDirectory()) return null
  return { name: basename(path), path: resolve(path), kind: 'folder' }
}

/** Much faster on large folders than localeCompare */
const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

const versionOf = (stats: Stats): FileVersion => `${stats.mtimeMs}-${stats.size}`

async function statOrNull(path: string): Promise<Stats | null> {
  try {
    return await stat(path)
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return null
    throw error
  }
}

function checkName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed || trimmed === '.' || trimmed === '..' || /[\\/\0]/.test(trimmed)) throw new Error(`Not a usable name: ${name}`)
  return trimmed
}

/** Null when it is not UTF-8 text. */
export function textOf(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null
  try {
    // The byte order mark is kept, for the file to be saved as it was
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return null
  }
}

/** What a file or folder is to be called, and where it goes when that is another folder */
interface Destination { path: string; name: string; folder?: string }

export type ExplorerRequest = Exclude<FilesRequest, { op: 'root' } | GitRequest | NoteTasksRequest | OpenInBrowserRequest>

export class Explorer {
  constructor(
    private readonly root: string,
    private readonly workspaceRoot: string,
    private readonly moveToTrash: MoveToTrash,
    private readonly workspaceRoots = () => getWorkspaces().map(workspace => workspace.rootPath),
    private readonly home = homedir(),
  ) {}

  async run(request: ExplorerRequest): Promise<FilesResult> {
    switch (request.op) {
      case 'list': return this.list(request.path)
      case 'read': return this.read(request.path)
      case 'stat': return this.versions(request.paths)
      case 'write': return this.write(request.path, request.text, request.version)
      case 'create': return this.create(request.folder, request.name, request.kind)
      case 'rename': return this.rename(request.path, request.name, request.folder)
      case 'linksTo': return this.linksTo(request, request.shown)
      case 'renameAndUpdate': return this.renameAndUpdate(request, request.skip, request.shown)
      case 'trash': return this.trash(request.path)
      case 'resolveLink': return this.link(request.from, request.target, request.byPath, request.shown)
      case 'search': return searchFiles(this.root, request.query, request.shown)
      case 'searchText': return this.searchText(request.query, request.shown)
      case 'attach': return this.attach(request.note, request.name, request.data, request.shown)
      case 'templates': return listTemplates(this.root, request.shown)
      case 'template': return this.template(request.path, request.title, request.now)
      case 'noteProperties': return this.holdsHome ? [] : noteProperties(await this.allowed(request.path), request.deep, MAX_BYTES, this.mayRead)
      case 'backlinks': return this.backlinks(request.path, request.shown)
      case 'graph': return this.holdsHome ? null : noteGraph(this.root, MAX_BYTES, this.mayRead, request.shown)
      default: throw new Error(`Unknown file operation: ${(request as { op: string }).op}`)
    }
  }

  private inRoot(path: string): string {
    const clean = normalize(path)
    if (!isAbsolute(clean) || !isWithin(clean, this.root)) throw new Error('Access denied: outside the working directory')
    return clean
  }

  /** The path, once it is known to be in the root and not a secret the app never opens. */
  async allowed(path: string): Promise<string> {
    const clean = this.inRoot(path)
    // A link in the root may lead out of it, so only the rules on secret files are left to check
    const real = await realpath(clean).catch(() => clean)
    await validateFilePath(clean, [dirname(real)])
    await validateFilePath(real, [dirname(real)])
    return clean
  }

  private readonly mayRead = (path: string) => this.allowed(path).then(() => true, () => false)

  private async list(path: string): Promise<FileEntry[]> {
    const folder = await this.allowed(path)
    const found = await Promise.all((await readdir(folder, { withFileTypes: true }))
      .filter(item => !SKIPPED.has(item.name) && !item.name.startsWith(TEMPORARY))
      .map(async (item): Promise<FileEntry | null> => {
        const itemPath = join(folder, item.name)
        // A link counts as what it leads to; a broken one still shows, so it can be removed
        const target = item.isSymbolicLink() ? await stat(itemPath).catch(() => null) : item
        if (target && !target.isDirectory() && !target.isFile()) return null
        return { name: item.name, path: itemPath, kind: target?.isDirectory() ? 'folder' : 'file' }
      }))
    return found
      .filter(entry => entry !== null)
      .sort((a, b) => a.kind === b.kind ? names.compare(a.name, b.name) : a.kind === 'folder' ? -1 : 1)
  }

  private async read(path: string): Promise<FileContent> {
    const file = await this.allowed(path)
    const stats = await stat(file)
    if (!stats.isFile()) throw new Error('Not a file')
    if (stats.size > MAX_BYTES) return { unreadable: 'too-large' }
    const text = textOf(await readFile(file))
    return text === null ? { unreadable: 'binary' } : { text, version: versionOf(stats) }
  }

  private async versions(paths: string[]): Promise<(FileVersion | null | { unknown: true })[]> {
    return Promise.all(paths.map(async path => {
      try {
        const stats = await statOrNull(await this.allowed(path))
        return stats?.isFile() ? versionOf(stats) : null
      } catch {
        // Says nothing about the other files
        return { unknown: true as const }
      }
    }))
  }

  private async write(path: string, text: string, version: FileVersion | null): Promise<WriteResult> {
    const link = await this.allowed(path)
    const file = await realpath(link).catch(() => link)
    if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('The file is too large')
    if (version !== null) {
      const stats = await statOrNull(file)
      if (!stats) return { conflict: true }
      if (versionOf(stats) !== version) {
        // Already saved, when the answer to an earlier write got lost with the connection
        const same = stats.size === Buffer.byteLength(text) && await readFile(file, 'utf8') === text
        return same ? { version: versionOf(stats) } : { conflict: true }
      }
    }
    const unchanged = async () => {
      if (version === null) return true
      const stats = await statOrNull(file)
      return !!stats && versionOf(stats) === version
    }
    if (!await replaceFile(file, text, unchanged)) return { conflict: true }
    return { version: versionOf(await stat(file)) }
  }

  private async create(folder: string, name: string, kind: FileEntry['kind']): Promise<FileEntry> {
    const parent = await this.allowed(folder)
    const path = await this.allowed(join(parent, checkName(name)))
    try {
      if (kind === 'folder') await mkdir(path)
      else await writeFile(path, '', { flag: 'wx' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`Already there: ${basename(path)}`)
      throw error
    }
    return { name: basename(path), path, kind }
  }

  private async destination({ path, name, folder }: Destination): Promise<string> {
    if (folder === undefined) return join(dirname(path), checkName(name))
    const parent = await this.allowed(folder)
    if (isWithin(realPath(parent), realPath(path))) throw new Error('A folder cannot go into itself')
    return join(parent, checkName(name))
  }

  private async rename(path: string, name: string, folder?: string): Promise<FileEntry> {
    const from = await this.changeable(await this.allowed(path))
    const to = await this.allowed(await this.destination({ path: from, name, folder }))
    const [source, taken] = await Promise.all([lstat(from), lstat(to).catch(() => null)])
    // On a disk that ignores case, "Note.md" is already there when it is "note.md" that gets renamed
    if (taken && !(taken.ino === source.ino && taken.dev === source.dev)) throw new Error(`Already there: ${basename(to)}`)
    await rename(from, to)
    return { name: basename(to), path: to, kind: (await statOrNull(to))?.isDirectory() ? 'folder' : 'file' }
  }

  private async changesFor(wanted: Destination, shown?: string[]): Promise<{ changes: NoteChange[]; partial: boolean }> {
    if (this.holdsHome) return { changes: [], partial: false }
    const from = await this.allowed(wanted.path)
    const to = await this.destination({ ...wanted, path: from })
    const { files, partial } = await walkAll(this.root, shown)
    return { changes: await linkChanges(this.root, files, belowRoot(this.root, from), belowRoot(this.root, to), MAX_BYTES), partial }
  }

  private async linksTo(wanted: Destination, shown?: string[]): Promise<FileOperations['linksTo']['result']> {
    const { changes, partial } = await this.changesFor(wanted, shown)
    // Those that cannot be written for the new name too: the user is to know of them before
    return { links: changes.reduce((sum, change) => sum + change.links + change.impossible, 0), notes: changes.length, ...(partial && { partial }) }
  }

  /** Renamed first: when something goes wrong after that, a link is broken but no text is lost. */
  private async renameAndUpdate(wanted: Destination, skip: string[] = [], shown?: string[]): Promise<{ entry: FileEntry; failed: string[] }> {
    const { changes } = await this.changesFor(wanted, shown)
    const entry = await this.rename(wanted.path, wanted.name, wanted.folder)
    const skipped = new Set(skip.map(note => normalize(note)))
    const written = new Set<string>()
    const failed: string[] = []
    for (const change of changes) {
      const note = join(this.root, change.moved)
      const real = await realpath(note).catch(() => note)
      // The same note by another path
      if (written.has(real)) continue
      const isDone = !skipped.has(join(this.root, change.note)) && await this.replaceText(note, change.before, change.after).catch(() => false)
      if (isDone) written.add(real)
      if (!isDone || change.impossible > 0) failed.push(note)
    }
    return { entry, failed }
  }

  /** False when the file has another text than `before`, or cannot be written as it was. */
  private async replaceText(path: string, before: string, after: string): Promise<boolean> {
    if (before === after) return true
    const content = await this.read(path)
    // Changed meanwhile, or with bytes that are no text and would be lost
    if (!('text' in content) || content.text !== before) return false
    return !('conflict' in await this.write(path, after, content.version))
  }

  /** `unread`: a file with secrets too, which can be thrown away without being opened */
  async trash(path: string, unread = false): Promise<null> {
    const target = await this.changeable(unread ? this.inRoot(path) : await this.allowed(path))
    await lstat(target)
    await this.moveToTrash(target)
    return null
  }

  /** A path that may be renamed or removed: not one the app itself needs, nor a folder with one in it. */
  private async changeable(target: string): Promise<string> {
    // Only its folder is followed: renaming or removing a link leaves what it leads to alone
    const place = join(realPath(dirname(target)), basename(target))
    const needed = [this.root, homedir(), CONFIG_DIR, ...sharedFolders(), ...foldersInUse([this.workspaceRoot, ...this.workspaceRoots()])]
      .find(folder => isWithin(realPath(folder), place))
    if (needed) throw new Error(`The app uses this folder: ${needed}`)
    await access(dirname(target), constants.W_OK)
    return target
  }

  private async link(from: string, target: string, byPath = false, shown: string[] = []): Promise<string | null> {
    const file = await this.allowed(from)
    const found = byPath ? await resolvePath(this.root, file, target) : await resolveLink(this.root, file, target, shown)
    return found && this.allowed(found)
  }

  /** The home folder is not a set of notes, and what looks in them reads every one below it. */
  private get holdsHome() { return isWithin(this.home, this.root) }

  private async searchText(query: string, shown?: string[]): Promise<TextSearchResult> {
    if (this.holdsHome) return { notes: [], more: false }
    return searchText(this.root, query, MAX_BYTES, this.mayRead, shown)
  }

  private async attach(note: string, name: string, data: string, shown?: string[]): Promise<{ path: string; link: string }> {
    const from = await this.allowed(note)
    const bytes = Buffer.from(data, 'base64')
    if (bytes.length > MAX_PICTURE_BYTES) throw new Error('The picture is too large')
    if (!/\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i.test(name)) throw new Error(`Not a picture: ${name}`)
    const path = await savePicture(await this.allowed(await pictureFolder(this.root, from)), name, bytes)
    // The name is enough when no other file has it
    const same = this.holdsHome ? [] : (await walk(this.root, shown)).filter(file => comparable(basename(file)) === comparable(basename(path)))
    return { path, link: same.length === 1 ? basename(path) : belowRoot(this.root, path).slice(1) }
  }

  private async template(path: string, title: string, now: string): Promise<{ text: string }> {
    const content = await this.read(path)
    if (!('text' in content)) throw new Error('Not a template')
    return { text: await fillTemplate(this.root, content.text.replace(/^\uFEFF/, ''), title, parseNow(now)) }
  }

  private async backlinks(path: string, shown?: string[]): Promise<string[]> {
    if (this.holdsHome) return []
    return findBacklinks(this.root, await this.allowed(path), MAX_BYTES, shown)
  }
}
