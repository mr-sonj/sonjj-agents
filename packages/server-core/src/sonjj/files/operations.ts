/** What the file explorer can do. Everything stays in the root; links in it are followed, wherever they lead. */

import { constants, statSync, type Stats } from 'node:fs'
import { access, lstat, mkdir, readdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, normalize, resolve } from 'node:path'
import { validateFilePath } from '@craft-agent/server-core/handlers'
import { getWorkspaces } from '@craft-agent/shared/config'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'
import type { FileContent, FileEntry, FilesRequest, FilesResult, FileVersion, GitRequest, WriteResult } from '@craft-agent/shared/sonjj/files/types'
import { realPath } from '@craft-agent/shared/sonjj/project-folders'
import { loadWorkspaceConfig } from '@craft-agent/shared/workspaces'
import { foldersInUse } from '../project-folders'
import { isWithin, type MoveToTrash } from '../shared/trash'
import { findBacklinks } from './backlinks'
import { replaceFile, TEMPORARY } from './replace-file'
import { resolveLink, resolvePath } from './resolve-link'
import { searchFiles } from './search'
import { SKIPPED } from './walk'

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

export type ExplorerRequest = Exclude<FilesRequest, { op: 'root' } | GitRequest>

export class Explorer {
  constructor(
    private readonly root: string,
    private readonly workspaceRoot: string,
    private readonly moveToTrash: MoveToTrash,
    private readonly workspaceRoots = () => getWorkspaces().map(workspace => workspace.rootPath),
    private readonly home = homedir(),
  ) {}

  run(request: ExplorerRequest): Promise<FilesResult> {
    switch (request.op) {
      case 'list': return this.list(request.path)
      case 'read': return this.read(request.path)
      case 'stat': return this.versions(request.paths)
      case 'write': return this.write(request.path, request.text, request.version)
      case 'create': return this.create(request.folder, request.name, request.kind)
      case 'rename': return this.rename(request.path, request.name)
      case 'trash': return this.trash(request.path)
      case 'resolveLink': return this.link(request.from, request.target, request.byPath, request.shown)
      case 'search': return searchFiles(this.root, request.query, request.shown)
      case 'backlinks': return this.backlinks(request.path, request.shown)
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

  private async rename(path: string, name: string): Promise<FileEntry> {
    const from = await this.changeable(await this.allowed(path))
    const to = await this.allowed(join(dirname(from), checkName(name)))
    const [source, taken] = await Promise.all([lstat(from), lstat(to).catch(() => null)])
    // On a disk that ignores case, "Note.md" is already there when it is "note.md" that gets renamed
    if (taken && !(taken.ino === source.ino && taken.dev === source.dev)) throw new Error(`Already there: ${basename(to)}`)
    await rename(from, to)
    return { name: basename(to), path: to, kind: (await statOrNull(to))?.isDirectory() ? 'folder' : 'file' }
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
    const needed = [this.root, homedir(), CONFIG_DIR, ...foldersInUse([this.workspaceRoot, ...this.workspaceRoots()])]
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

  private async backlinks(path: string, shown?: string[]): Promise<string[]> {
    // The home folder is not a set of notes, and this reads every one below it
    if (isWithin(this.home, this.root)) return []
    return findBacklinks(this.root, await this.allowed(path), MAX_BYTES, shown)
  }
}
