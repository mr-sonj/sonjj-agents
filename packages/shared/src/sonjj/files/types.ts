/** The file explorer's requests to the server that holds the workspace's folder. Paths are absolute. */

import type { GitOperations } from '../git/types'

export type * from '../git/types'

export interface FileEntry {
  name: string
  path: string
  kind: 'file' | 'folder'
}

/** Changes whenever the file does. */
export type FileVersion = string

export type FileContent =
  | { text: string; version: FileVersion }
  | { unreadable: 'binary' | 'too-large' }

/** `conflict`: the file is not the version the edit started from, nothing was written. */
export type WriteResult = { version: FileVersion } | { conflict: true }

export interface FileMatch {
  name: string
  path: string
  /** From the root, `/` between folders; empty in the root itself */
  folder: string
  /** What to write in `[[ ]]` for this file; null when its name cannot stand there */
  link: string | null
}

/** Names starting with a dot that the user has shown: looked in too */
interface Shown { shown?: string[] }

/** Each operation: what it is asked with, and what it answers. */
export interface FileOperations extends GitOperations {
  /** The workspace's working directory; null when it has none */
  root: { request: object; result: FileEntry | null }
  list: { request: { path: string }; result: FileEntry[] }
  read: { request: { path: string }; result: FileContent }
  /** In the order asked; null for a file that is gone, `unknown` for one that cannot be looked at */
  stat: { request: { paths: string[] }; result: (FileVersion | null | { unknown: true })[] }
  /** `version: null` writes whatever is on disk */
  write: { request: { path: string; text: string; version: FileVersion | null }; result: WriteResult }
  create: { request: { folder: string; name: string; kind: FileEntry['kind'] }; result: FileEntry }
  rename: { request: { path: string; name: string }; result: FileEntry }
  trash: { request: { path: string }; result: null }
  /** `from`: the file the link is in. `byPath`: an ordinary link, a path from there, instead of a `[[link]]` */
  resolveLink: { request: { from: string; target: string; byPath?: boolean } & Shown; result: string | null }
  /** Files by name, best first */
  search: { request: { query: string } & Shown; result: FileMatch[] }
  /** The notes with a link to this file */
  backlinks: { request: { path: string } & Shown; result: string[] }
}

export type FileOperation = keyof FileOperations
export type FilesRequest = { [Op in FileOperation]: { op: Op } & FileOperations[Op]['request'] }[FileOperation]
export type FilesResult = FileOperations[FileOperation]['result']
