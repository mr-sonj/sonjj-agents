/** What git says about the workspace's folder, for the colors in the tree and the panel below it. */

import type { GitChange, GitCommitNeeds, GitStatus } from '@craft-agent/shared/sonjj/files/types'
import type { FilesStore } from '../files/store'
import { folderOf } from '../files/paths'

export type Mark = GitChange['kind']

export interface GitState {
  /** Null when git is of no use here, or not known yet */
  status: GitStatus | 'no-repository' | null
  /** The files that changed, and the folders they are in. By path, as `keyOf` writes it */
  marks: ReadonlyMap<string, Mark>
  /** Why git could not be asked */
  error: string | null
  busy: boolean
  /** The file or folder whose earlier commits are shown in place of the changes */
  history: string | null
  /** The folder of the chat on screen, when it is in a repository of its own */
  inside: { folder: string; changes: GitChange[] } | null
}

/** What was typed in a file is not on disk, so git would work without it. */
export class UnsavedError extends Error {
  constructor(readonly path: string) { super(`Not saved: ${path}`) }
}

/** To what an earlier try said it needs */
export interface CommitAnswers {
  withSecrets?: boolean
  author?: string
}

const STRENGTH: Record<Mark, number> = { new: 0, deleted: 1, modified: 2, conflict: 3 }

/** A Mac may keep an accent apart from its letter in a file's name; git always gives them as one. */
export const keyOf = (path: string) => path.normalize('NFC')

/** Folders take the color of the strongest change in them; one with something deleted counts as modified. */
export function marksOf(changes: GitChange[]): Map<string, Mark> {
  const marks = new Map<string, Mark>()
  for (const change of changes) {
    const { kind } = change
    const path = keyOf(change.path)
    marks.set(path, kind)
    const inFolder = kind === 'deleted' ? 'modified' : kind
    for (let folder = folderOf(path); folder; folder = folderOf(folder)) {
      const known = marks.get(folder)
      // The folders above have it already
      if (known && STRENGTH[known] >= STRENGTH[inFolder]) break
      marks.set(folder, inFolder)
    }
  }
  return marks
}

const changesIn = (status: GitState['status']) => status && status !== 'no-repository' ? status.changes : []

export class GitStore {
  private listeners = new Set<() => void>()
  private asked = 0
  private askedInside = 0
  /** Where the chat on screen works. The workspace's own status leaves out a repository in there */
  private folder: string | null = null
  state: GitState = { status: null, marks: new Map(), error: null, busy: false, history: null, inside: null }
  /** The message being typed; kept while the tree is out of sight */
  message = ''
  /** Where to push the first time, kept for when it did not work */
  remote = ''

  constructor(private readonly files: FilesStore) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getState = () => this.state

  private update(change: Partial<GitState>) {
    this.state = { ...this.state, ...change }
    this.listeners.forEach(listener => listener())
  }

  showHistory = (path: string | null) => this.update({ history: path })

  /** Null for a chat that works in the workspace's own folder. */
  setFolder(folder: string | null): void {
    if (folder === this.folder) return
    this.folder = folder
    void this.loadInside()
  }

  async load(): Promise<void> {
    await Promise.all([this.loadRoot(), this.loadInside()])
  }

  private async loadInside(): Promise<void> {
    const turn = ++this.askedInside
    const { folder } = this
    const status = folder === null ? null : await this.files.api('gitStatus', { folder }).catch(() => null)
    if (turn !== this.askedInside) return
    const inside = folder !== null && status && status !== 'no-repository' ? { folder, changes: status.changes } : null
    if (inside || this.state.inside) this.update({ inside, marks: marksOf([...changesIn(this.state.status), ...inside?.changes ?? []]) })
  }

  private async loadRoot(): Promise<void> {
    const turn = ++this.asked
    try {
      const status = await this.files.api('gitStatus', {})
      // Only the last answer counts
      if (turn === this.asked) this.update({ status, marks: marksOf([...changesIn(status), ...this.state.inside?.changes ?? []]), error: null })
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error)
      // A server from before Git was here: as if there were none
      if (turn === this.asked) this.update({ error: said.includes('Unknown file operation') ? null : said })
    }
  }

  discard = (paths: string[]) => this.change(() => this.files.api('gitDiscard', { paths }))

  writeMessage = () => this.change(() => this.files.api('gitMessage', {}))

  commit = (message: string, answers: CommitAnswers = {}) => this.change<GitCommitNeeds | null>(() => this.files.api('gitCommit', { message, ...answers }), () => true)

  resolve = (path: string) => this.change(() => this.files.api('gitResolve', { path }), unsaved => keyOf(unsaved) === keyOf(path))

  restore = (id: string, path: string, to: string) =>
    this.change(() => this.files.api('gitRestore', { id, path, to }), unsaved => keyOf(unsaved) === keyOf(to))

  ignore = (path: string) => this.change(() => this.files.api('gitIgnore', { path }))

  fetch = () => this.change(() => this.files.api('gitFetch', {}))

  pull = () => this.change(() => this.files.api('gitPull', {}))

  abortMerge = () => this.change(() => this.files.api('gitAbortMerge', {}))

  init = () => this.change(() => this.files.api('gitInit', {}))

  push = (remote?: string) => this.change(() => this.files.api('gitPush', { remote }))

  /**
   * One at a time, with everything typed on disk first, and a new look at the disk after, also when it failed.
   * `needs`: the open files it cannot do without; not done when one of them could not be saved.
   */
  private async change<T>(action: () => Promise<T>, needs: (path: string) => boolean = () => false): Promise<T | null> {
    if (this.state.busy) return null
    this.update({ busy: true })
    try {
      if (!await this.files.saveAll()) {
        const unsaved = this.files.state.tabs.find(tab => tab.state.dirty && needs(tab.state.path))
        if (unsaved) throw new UnsavedError(unsaved.state.path)
      }
      this.files.forgetRecent()
      return await action()
    } finally {
      await Promise.all([this.files.refresh(), this.load()])
      this.update({ busy: false })
    }
  }
}

const stores = new WeakMap<FilesStore, GitStore>()

export function gitStore(files: FilesStore): GitStore {
  let store = stores.get(files)
  if (!store) stores.set(files, store = new GitStore(files))
  return store
}
