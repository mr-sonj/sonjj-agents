/** The open files of a workspace. Kept outside React, so switching workspaces does not lose them. */

import type { FileContent, FileEntry, FileOperations } from '@craft-agent/shared/sonjj/files/types'
import { filesApi, type FilesApi } from './api'
import { OpenFile } from './open-file'
import { folderOf, isIn, movedPath } from './paths'
import { tabMemory, type TabMemory } from './remembered-tabs'

export interface FilesState {
  tabs: OpenFile[]
  active: OpenFile | null
  /** What the graph of notes is about; null when it is closed */
  graph: GraphScope | null
  /** The graph is shown, over the active file */
  graphShown: boolean
  /** Narrow windows show the open file over the chat */
  covering: boolean
  /** Goes up when the folders may have changed */
  refreshes: number
  /** As `refreshes`, and also while an agent works: only for what is quick to read again */
  looks: number
  /** Goes up when a file was saved here */
  saves: number
  /** Goes up when the user asks for a file, see `takeFocus` */
  focuses: number
  expanded: ReadonlySet<string>
  /** What is looked for in the box over the tree */
  query: string
  /** The folder a link led to. In the tree even when its name starts with a dot. `isMarked`: until a file is opened */
  revealed: { path: string; isMarked: boolean } | null
}

/** `folder`: null for all of them. `around`: only what is near the active note, in any folder */
export interface GraphScope { folder: string | null; around: boolean }

/** Another name, and another folder if one is given */
export interface Destination { name: string; folder?: string }

/** When to look for a list the server is to fill in */
const LIST_MS = [4000, 7000, 12_000]

export class FilesStore {
  private listeners = new Set<() => void>()
  private wantsFocus = false
  private seen = new WeakSet<OpenFile>()
  private opening = new Map<string, Promise<boolean>>()
  state: FilesState = { tabs: [], active: null, graph: null, graphShown: false, covering: false, refreshes: 0, looks: 0, saves: 0, focuses: 0, expanded: new Set(), query: '', revealed: null }

  /** Until the tabs of last time are back, what is open says nothing about what to remember */
  private restored: boolean
  private restoring: Promise<void> | null = null
  private remembered = ''

  /** Whether other people have this file too (`sonjj/team`) */
  isShared: (path: string) => boolean = () => false

  constructor(readonly api: FilesApi, private readonly memory?: TabMemory) {
    this.restored = !memory
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private listTimers: Array<ReturnType<typeof setTimeout>> = []

  getState = () => this.state

  private update(change: Partial<FilesState>) {
    this.state = { ...this.state, ...change }
    if (this.state.active) this.seen.add(this.state.active)
    this.remember()
    this.listeners.forEach(listener => listener())
  }

  private remember() {
    if (!this.memory || !this.restored) return
    const tabs = { paths: this.state.tabs.map(tab => tab.state.path), active: this.state.active?.state.path ?? null }
    const text = JSON.stringify(tabs)
    if (text === this.remembered) return
    this.remembered = text
    this.memory.write(tabs)
  }

  /** Open the tabs of last time, without the keyboard. Tried again with the next `refresh` when the server does not answer. */
  private restore(): Promise<void> {
    if (this.restored) return Promise.resolve()
    return this.restoring ??= this.readRemembered().catch(() => {}).finally(() => { this.restoring = null })
  }

  private async readRemembered(): Promise<void> {
    const { paths, active } = this.memory!.read()
    const versions = paths.length > 0 ? await this.api('stat', { paths }) : []
    const there = paths.filter((_, i) => typeof versions[i] === 'string')
    const contents = await Promise.all(there.map(path => this.api('read', { path }).catch(() => null)))
    // Not to be read, or the server went away meanwhile: then this fails too, and nothing is forgotten
    if (contents.includes(null)) await this.api('stat', { paths })
    const isOpen = (path: string) => this.state.tabs.some(tab => tab.state.path === path)
    const tabs = there.flatMap((path, i) => {
      const content = contents[i]
      return content && 'text' in content && !isOpen(path) ? [this.makeTab(path, content)] : []
    })
    this.restored = true
    const all = [...tabs, ...this.state.tabs]
    this.update({ tabs: all, active: this.state.active ?? all.find(tab => tab.state.path === active) ?? all[0] ?? null })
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
    // Back from last time while it was read
    const there = this.state.tabs.find(tab => tab.state.path === path)
    const tab = there ?? this.makeTab(path, content)
    if (!there) this.update({ tabs: [...this.state.tabs, tab] })
    this.show(tab)
    return true
  }

  private makeTab(path: string, content: Extract<FileContent, { text: string }>): OpenFile {
    // The tab may move, into a shared folder or out of it
    const tab: OpenFile = new OpenFile(path, content.text, content.version, this.api, undefined, () => this.isShared(tab.state.path))
    let wasDirty = false
    tab.subscribe(() => {
      const { dirty } = tab.state
      if (wasDirty && !dirty) {
        this.update({ saves: this.state.saves + 1 })
        if (tab.state.text.includes('file-list:')) this.awaitList()
      }
      wasDirty = dirty
    })
    return tab
  }

  /** The server fills in a list of notes some seconds after the note is saved. */
  private awaitList() {
    this.listTimers.forEach(clearTimeout)
    this.listTimers = LIST_MS.map(wait => setTimeout(() => void this.lookAtTabs(), wait))
  }

  /** The user asks for this file: it gets the keyboard too. */
  show(tab: OpenFile) {
    if (this.state.active !== tab) void this.state.active?.save()
    this.wantsFocus = true
    const { revealed } = this.state
    this.update({ active: tab, revealed: revealed && { ...revealed, isMarked: false }, graphShown: false, covering: true, focuses: this.state.focuses + 1 })
  }

  showGraph(graph: GraphScope | null = this.state.graph) {
    void this.state.active?.save()
    this.update({ graph, graphShown: graph !== null, covering: true })
  }

  closeGraph() {
    this.update({ graph: null, graphShown: false })
  }

  /** Whether the file shown is to get the keyboard. Once per `show`: a tab that comes up because another one went away must not take it from the chat. */
  takeFocus(): boolean {
    const wanted = this.wantsFocus
    this.wantsFocus = false
    return wanted
  }

  /** Until then a tab needs no editor: many may be back from last time. */
  wasShown = (tab: OpenFile) => this.seen.has(tab)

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

  /** Close the graph and every tab that can be saved. Gives back the ones still open. */
  async closeAll(): Promise<OpenFile[]> {
    this.closeGraph()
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
    this.update({ tabs: left, active: next, graphShown: this.state.graphShown || (!next && this.state.graph !== null) })
  }

  /** True when everything typed is on disk. */
  async saveAll(): Promise<boolean> {
    return (await Promise.all(this.state.tabs.map(tab => tab.save()))).every(Boolean)
  }

  setQuery(query: string) {
    this.update({ query })
  }

  /** Look for something, where the user can see what is found. */
  search(query: string) {
    this.uncover()
    this.setQuery(query)
  }

  toggleFolder(path: string, expand = !this.state.expanded.has(path)) {
    const expanded = new Set(this.state.expanded)
    if (expand) expanded.add(path)
    else expanded.delete(path)
    this.update({ expanded })
  }

  /** Open the tree down to this folder. */
  reveal(path: string, root: string) {
    this.uncover()
    const expanded = new Set(this.state.expanded)
    for (let folder = path; folder && folder !== root && isIn(folder, root); folder = folderOf(folder)) expanded.add(folder)
    this.update({ expanded, query: '', revealed: { path, isMarked: true } })
  }

  /** The user picks which dot names are shown: no exception any more. */
  unreveal() {
    this.update({ revealed: null })
  }

  async create(folder: string, name: string, kind: FileEntry['kind']): Promise<FileEntry> {
    const entry = await this.api('create', { folder, name, kind })
    this.toggleFolder(folder, true)
    this.refreshFolders()
    if (kind === 'file') await this.open(entry.path)
    return entry
  }

  /** How many links another name would break; none for a server from before this. Fails when that could not be found out. */
  async linksTo(path: string, to: Destination): Promise<FileOperations['linksTo']['result']> {
    await this.saveAll()
    return this.api('linksTo', { path, ...to }).catch(error => {
      if (String(error).includes('Unknown file operation')) return { links: 0, notes: 0 }
      throw error
    })
  }

  /** A new name, a new place or both. Gives back the notes with links that should have been changed too, and were not. */
  async rename(path: string, to: Destination, updatesLinks = false): Promise<string[]> {
    // A write under way would make the old file again
    await (updatesLinks ? this.saveAll() : Promise.all(this.tabsIn(path).map(tab => tab.save())))
    // What is typed there would be in conflict with the new links
    const skip = this.state.tabs.filter(tab => tab.state.dirty).map(tab => tab.state.path)
    const renamed = updatesLinks
      ? this.api('renameAndUpdate', { path, ...to, skip })
      : this.api('rename', { path, ...to }).then(entry => ({ entry, failed: [] }))
    const { entry, failed } = await renamed.catch(error => {
      // It may be done all the same, when only the answer got lost
      this.refreshFolders()
      throw error
    })
    const inside = this.tabsIn(path)
    inside.forEach(tab => tab.moveTo(movedPath(tab.state.path, path, entry.path)))
    const { graph, revealed } = this.state
    this.update({
      revealed: revealed && { ...revealed, path: movedPath(revealed.path, path, entry.path) },
      expanded: new Set([...this.state.expanded].map(folder => movedPath(folder, path, entry.path))),
      graph: graph?.folder ? { ...graph, folder: movedPath(graph.folder, path, entry.path) } : graph,
    })
    // Open notes show their new links
    if (updatesLinks) await this.refresh()
    else this.refreshFolders()
    return failed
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
    this.update({ refreshes: this.state.refreshes + 1, looks: this.state.looks + 1 })
  }

  /** Something else may have changed the files: look again. */
  async refresh(): Promise<void> {
    this.refreshFolders()
    await this.restore()
    await this.lookAtTabs()
  }

  /** An agent at work may have changed files: look at the folders on screen and the open files. Not at every note, as `refresh` may. */
  async glance(): Promise<void> {
    this.update({ looks: this.state.looks + 1 })
    await this.lookAtTabs()
  }

  /** Before Git or an old version puts another text in the files */
  forgetRecent(): void {
    this.state.tabs.forEach(tab => tab.forgetRecent())
  }

  async lookAtTabs(): Promise<void> {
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

/** The workspace whose files these are */
export const workspaceOf = (store: FilesStore) => [...stores].find(([, item]) => item === store)?.[0] ?? ''

export function filesStore(workspaceId: string): FilesStore {
  let store = stores.get(workspaceId)
  if (!store) stores.set(workspaceId, store = new FilesStore(filesApi(workspaceId), tabMemory(workspaceId)))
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
let showTree = () => {}

/** The store whose tabs are on screen, and what brings its tree into view. */
export function setShownStore(store: FilesStore | null, show = () => {}) {
  shownStore = store
  showTree = show
}

export const getShownStore = () => shownStore
export const showShownTree = () => showTree()
