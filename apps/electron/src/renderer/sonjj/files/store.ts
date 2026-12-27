/** The open files of a workspace. Kept outside React, so switching workspaces does not lose them. */

import type { FileEntry } from '@craft-agent/shared/sonjj/files/types'
import { filesApi, type FilesApi } from './api'
import { OpenFile } from './open-file'
import { isIn, movedPath } from './paths'

export interface FilesState {
  tabs: OpenFile[]
  active: OpenFile | null
  /** Narrow windows show the open file over the chat */
  covering: boolean
  /** Goes up when the folders may have changed */
  refreshes: number
  /** Goes up when a file was saved here */
  saves: number
  /** Goes up when the user asks for a file, see `takeFocus` */
  focuses: number
  expanded: ReadonlySet<string>
}

export class FilesStore {
  private listeners = new Set<() => void>()
  private wantsFocus = false
  private opening = new Map<string, Promise<boolean>>()
  state: FilesState = { tabs: [], active: null, covering: false, refreshes: 0, saves: 0, focuses: 0, expanded: new Set() }

  constructor(readonly api: FilesApi) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getState = () => this.state

  private update(change: Partial<FilesState>) {
    this.state = { ...this.state, ...change }
    this.listeners.forEach(listener => listener())
  }

  /** False when it is not a text file the app can edit. */
  async open(path: string): Promise<boolean> {
    const there = this.state.tabs.find(tab => tab.state.path === path)
    if (there) {
      this.show(there)
      return true
    }
    const opening = this.opening.get(path) ?? this.read(path).finally(() => this.opening.delete(path))
    this.opening.set(path, opening)
    return opening
  }

  private async read(path: string): Promise<boolean> {
    const content = await this.api('read', { path })
    if ('unreadable' in content) return false
    const tab = new OpenFile(path, content.text, content.version, this.api)
    let wasDirty = false
    tab.subscribe(() => {
      const { dirty } = tab.state
      if (wasDirty && !dirty) this.update({ saves: this.state.saves + 1 })
      wasDirty = dirty
    })
    this.update({ tabs: [...this.state.tabs, tab] })
    this.show(tab)
    return true
  }

  /** The user asks for this file: it gets the keyboard too. */
  show(tab: OpenFile) {
    if (this.state.active !== tab) void this.state.active?.save()
    this.wantsFocus = true
    this.update({ active: tab, covering: true, focuses: this.state.focuses + 1 })
  }

  /** Whether the file shown is to get the keyboard. Once per `show`: a tab that comes up because another one went away must not take it from the chat. */
  takeFocus(): boolean {
    const wanted = this.wantsFocus
    this.wantsFocus = false
    return wanted
  }

  uncover() {
    void this.state.active?.save()
    this.update({ covering: false })
  }

  /** Close a tab once it is saved. False, and still open, when it could not be. */
  async close(tab: OpenFile): Promise<boolean> {
    if (!await tab.save()) return false
    this.drop([tab])
    return true
  }

  /** Close every tab that can be saved. Gives back the ones still open. */
  async closeAll(): Promise<OpenFile[]> {
    const { tabs } = this.state
    const closed = await Promise.all(tabs.map(tab => this.close(tab)))
    return tabs.filter((_, i) => !closed[i])
  }

  /** Close without saving. */
  drop(gone: OpenFile[]) {
    gone.forEach(tab => tab.close())
    const { tabs, active } = this.state
    const left = tabs.filter(tab => !gone.includes(tab))
    const next = active && gone.includes(active) ? left[Math.min(tabs.indexOf(active), left.length - 1)] ?? null : active
    this.update({ tabs: left, active: next })
  }

  /** True when everything typed is on disk. */
  async saveAll(): Promise<boolean> {
    return (await Promise.all(this.state.tabs.map(tab => tab.save()))).every(Boolean)
  }

  toggleFolder(path: string, expand = !this.state.expanded.has(path)) {
    const expanded = new Set(this.state.expanded)
    if (expand) expanded.add(path)
    else expanded.delete(path)
    this.update({ expanded })
  }

  async create(folder: string, name: string, kind: FileEntry['kind']): Promise<FileEntry> {
    const entry = await this.api('create', { folder, name, kind })
    this.toggleFolder(folder, true)
    this.refreshFolders()
    if (kind === 'file') await this.open(entry.path)
    return entry
  }

  async rename(path: string, name: string): Promise<void> {
    const inside = this.tabsIn(path)
    // A write under way would make the old file again
    await Promise.all(inside.map(tab => tab.save()))
    const entry = await this.api('rename', { path, name })
    inside.forEach(tab => tab.moveTo(movedPath(tab.state.path, path, entry.path)))
    this.update({ expanded: new Set([...this.state.expanded].map(folder => movedPath(folder, path, entry.path))) })
    this.refreshFolders()
  }

  /** Gives back the open file that could not be saved, when that kept it from going to the trash. */
  async trash(path: string): Promise<OpenFile | null> {
    // What goes to the trash has everything typed, for when it is put back
    const inside = this.tabsIn(path)
    const saved = await Promise.all(inside.map(tab => tab.save()))
    const unsaved = inside.find((_, i) => !saved[i])
    if (unsaved) {
      this.show(unsaved)
      return unsaved
    }
    await this.api('trash', { path })
    // What was typed meanwhile is nowhere else
    this.drop(this.tabsIn(path).filter(tab => !tab.state.dirty))
    this.refreshFolders()
    return null
  }

  private tabsIn = (path: string) => this.state.tabs.filter(tab => isIn(tab.state.path, path))

  private refreshFolders() {
    this.update({ refreshes: this.state.refreshes + 1 })
  }

  /** Something else may have changed the files: look again. */
  async refresh(): Promise<void> {
    this.refreshFolders()
    const { tabs } = this.state
    if (tabs.length === 0) return
    const paths = tabs.map(tab => tab.state.path)
    const versions = await this.api('stat', { paths }).catch(() => null)
    if (!versions) return
    const gone: OpenFile[] = []
    await Promise.all(tabs.map(async (tab, i) => {
      // Renamed since it was asked: this is about the old name
      if (tab.state.path !== paths[i]) return
      const version = versions[i] ?? null
      if (typeof version === 'object' && version !== null) return
      if (await tab.seenOnDisk(version) === 'gone') gone.push(tab)
    }))
    if (gone.length > 0) this.drop(gone)
  }
}

const stores = new Map<string, FilesStore>()

export function filesStore(workspaceId: string): FilesStore {
  let store = stores.get(workspaceId)
  if (!store) stores.set(workspaceId, store = new FilesStore(filesApi(workspaceId)))
  return store
}

/** Save the open files of every workspace. False when some text is not on disk, or not within `patience`. */
export async function saveAllFiles(patience = 3000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), patience) })
  const saved = Promise.all([...stores.values()].map(store => store.saveAll())).then(all => all.every(Boolean))
  return Promise.race([saved, late]).finally(() => clearTimeout(timer))
}

let shownStore: FilesStore | null = null

/** The store whose tabs are on screen. */
export function setShownStore(store: FilesStore | null) {
  shownStore = store
}

export const getShownStore = () => shownStore
