/** The file explorer's requests to the server that holds the workspace's folder. Paths are absolute. */

import type { GitOperations } from '../git/types'
import type { NoteTasksOperations } from '../note-tasks/types'
import type { OpenInBrowserOperations } from '../open-in-browser/types'
import type { TeamOperations } from '../team/types'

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

/** A line of a note with the text looked for. */
export interface TextMatch {
  /** From 1 */
  line: number
  /** Where the match is in the line, and how long it is there */
  column: number
  length: number
  /** The line, or the part of a long one around the match */
  text: string
  /** Where the match is in `text` */
  at: number
}

/** `more`: there is more than was given back */
export interface TextSearchResult {
  notes: Array<{ name: string; path: string; folder: string; matches: TextMatch[] }>
  more: boolean
  /** There are more folders than were looked in */
  partial?: true
}

/** `missing`: a note with links to it that is not there. `file`: a picture or another file, no note */
export interface GraphNode {
  kind: 'note' | 'file' | 'tag' | 'missing'
  /** Of a tag its name without the `#`, of a missing note the name in the link */
  path: string
  /** When a note was made */
  created?: number
}

export interface NoteGraph {
  /** The folder all of it is in */
  root: string
  nodes: GraphNode[]
  /** Places in `nodes`: the note with the link, and what it leads to. Each once */
  links: Array<[number, number]>
  /** There are more folders than were looked in */
  partial?: true
}

/** Names starting with a dot that the user has shown: looked in too */
interface Shown { shown?: string[] }

/** Each operation: what it is asked with, and what it answers. */
export interface FileOperations extends GitOperations, NoteTasksOperations, OpenInBrowserOperations, TeamOperations {
  /** The workspace's working directory; null when it has none */
  root: { request: object; result: FileEntry | null }
  list: { request: { path: string }; result: FileEntry[] }
  read: { request: { path: string }; result: FileContent }
  /** In the order asked; null for a file that is gone, `unknown` for one that cannot be looked at */
  stat: { request: { paths: string[] }; result: (FileVersion | null | { unknown: true })[] }
  /** `version: null` writes whatever is on disk */
  write: { request: { path: string; text: string; version: FileVersion | null }; result: WriteResult }
  create: { request: { folder: string; name: string; kind: FileEntry['kind'] }; result: FileEntry }
  /** `folder`: where it goes, when that is another one */
  rename: { request: { path: string; name: string; folder?: string }; result: FileEntry }
  /** How many links would no longer lead where they do, and in how many notes. `partial`: there are more folders than were looked in */
  linksTo: { request: { path: string; name: string; folder?: string } & Shown; result: { links: number; notes: number; partial?: boolean } }
  /** Rename, and change those links. `skip`: notes to leave alone. `failed`: notes that still have such links */
  renameAndUpdate: { request: { path: string; name: string; folder?: string; skip?: string[] } & Shown; result: { entry: FileEntry; failed: string[] } }
  trash: { request: { path: string }; result: null }
  /** `from`: the file the link is in. `byPath`: an ordinary link, a path from there, instead of a `[[link]]` */
  resolveLink: { request: { from: string; target: string; byPath?: boolean } & Shown; result: string | null }
  /** Files by name, best first */
  search: { request: { query: string } & Shown; result: FileMatch[] }
  /** Notes by what is in them; `#tag` finds that tag, also among the properties, and the tags below it */
  searchText: { request: { query: string } & Shown; result: TextSearchResult }
  /** Save a picture for a note, `data` as base64. `link`: what to write in `[[ ]]` for it */
  attach: { request: { note: string; name: string; data: string } & Shown; result: { path: string; link: string } }
  templates: { request: Shown; result: FileEntry[] }
  /** The text of a template, for a note with this title. `now`: the user's own time, as `2026-12-27T09:05:00+07:00` */
  template: { request: { path: string; title: string; now: string }; result: { text: string } }
  /** The properties the notes in a folder have, for a list of them; `deep` with the folders in it */
  noteProperties: { request: { path: string; deep: boolean }; result: string[] }
  /** The notes with a link to this file */
  backlinks: { request: { path: string } & Shown; result: string[] }
  /** Null when the root is the home folder, whose notes are not read */
  graph: { request: Shown; result: NoteGraph | null }
}

export type FileOperation = keyof FileOperations
export type FilesRequest = { [Op in FileOperation]: { op: Op } & FileOperations[Op]['request'] }[FileOperation]
export type FilesResult = FileOperations[FileOperation]['result']
