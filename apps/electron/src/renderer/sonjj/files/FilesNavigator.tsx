/** The workspace's folder as a tree, in place of the chat list. */

import * as React from 'react'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { ChevronRight, Copy, Code, Eye, FilePlus, FolderOpen, FolderPlus, Globe, MessageSquarePlus, Pencil, Plus, RefreshCw, Trash2, Users, Waypoints } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { FileEntry } from '@craft-agent/shared/sonjj/files/types'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { Button } from '@/components/ui/button'
import { DropdownMenuCheckboxItem } from '@/components/ui/dropdown-menu'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { RenameDialog } from '@/components/ui/rename-dialog'
import {
  ContextMenu, ContextMenuTrigger, StyledContextMenuContent, StyledContextMenuItem, StyledContextMenuSeparator,
} from '@/components/ui/styled-context-menu'
import { DropdownMenu, DropdownMenuTrigger, StyledDropdownMenuContent, StyledDropdownMenuItem } from '@/components/ui/styled-dropdown'
import { useActiveWorkspace } from '@/context/AppShellContext'
import { isSessionsNavigation, useNavigationState } from '@/contexts/NavigationContext'
import { navigate, routes } from '@/lib/navigate'
import { getFileManagerName } from '@/lib/platform'
import { cn } from '@/lib/utils'
import { type ChangesActions, ChangesMenuItems, GitPanel, HistoryMenuItem, useChangesActions, useMark } from '@/sonjj/git'
import { canOpenInBrowser, hasBrowser, isWebPage, openInBrowser } from '@/sonjj/open-in-browser'
import { shareOf, sharesAtom, sharingAtom, standingOf } from '@/sonjj/team'
import { ConfirmDialog } from './ConfirmDialog'
import { dragSource, useDropFolder } from './dragging'
import { filesShownAtom } from './list-tab'
import { arrivesForFiles } from './show-files'
import { FileSearch } from './FileSearch'
import type { Place } from './open-file'
import { folderOf, isIn, nameOf } from './paths'
import { shownDots, toggleShownDot } from './shown-dots'
import type { Destination, FilesStore } from './store'
import { useAddToChat } from './use-add-to-chat'
import { errorText, useFilesStore, useOpenFile, useSelected } from './use-files'

type Naming = { kind: 'file' | 'folder'; folder: string } | { kind: 'rename'; entry: FileEntry }

/** Waiting for the user to say what becomes of the links */
interface Renaming { entry: FileEntry; to: Destination; links: number; notes: number }

interface Tree {
  store: FilesStore
  shownDots: ReadonlySet<string>
  /** Names starting with a dot, for the menu that shows them */
  onDotNames: (names: string[]) => void
  open: (path: string, place?: Place) => void
  /** A web page is shown there on a click, and edited from the menu */
  show: (path: string) => void
  startNaming: (naming: Naming) => void
  startTrash: (entry: FileEntry) => void
  addToChat: (entry: FileEntry) => void
  changes: ChangesActions
  move: (entry: FileEntry, folder: string) => void
  /** Null when the folder is on another computer */
  reveal: ((path: string) => void) | null
}

function useShownDots(workspaceId: string) {
  const [names, setNames] = React.useState(() => shownDots(workspaceId))
  return [names, (name: string) => setNames(toggleShownDot(workspaceId, name))] as const
}

/** Takes the place of everything after it in the list column while files are shown. */
export function FilesNavigator({ compensateForStoplight }: { compensateForStoplight: boolean }) {
  const [shown, setShown] = useAtom(filesShownAtom)
  const store = useFilesStore()
  const workspace = useActiveWorkspace()
  const navState = useNavigationState()
  const inSessions = isSessionsNavigation(navState)

  // Another list picked in the sidebar is there to be seen
  const list = inSessions ? JSON.stringify(navState.filter) : navState.navigator
  const lastList = React.useRef(list)
  React.useEffect(() => {
    const isWanted = arrivesForFiles()
    if (lastList.current === list) return
    lastList.current = list
    if (!isWanted) setShown(false)
  }, [navState, list, setShown])

  if (!shown || !inSessions || !store || !workspace) return null
  return (
    <div className="flex min-h-0 flex-1 flex-col [&~*]:hidden">
      <Files key={workspace.id} store={store} workspaceId={workspace.id} isRemote={!!workspace.remoteServer} compensateForStoplight={compensateForStoplight} />
    </div>
  )
}

/** The workspace's folder: undefined until it is known, null when it has none. */
export function useRoot(store: FilesStore) {
  const refreshes = useSelected(store, state => state.refreshes)
  const [root, setRoot] = React.useState<FileEntry | null>()
  const [error, setError] = React.useState<string | null>(null)
  React.useEffect(() => {
    let stale = false
    store.api('root', {}).then(
      folder => { if (!stale) { setRoot(folder); setError(null) } },
      err => { if (!stale) setError(errorText(err)) },
    )
    return () => { stale = true }
  }, [store, refreshes])

  return { root, error }
}

/** What the rows of a tree can do, and the dialogs some of it needs. `root`: the top of the workspace's files */
export function useTree(store: FilesStore, workspaceId: string, isRemote: boolean, root: string | undefined) {
  const { t } = useTranslation()
  const [naming, setNaming] = React.useState<Naming | null>(null)
  const [trashing, setTrashing] = React.useState<FileEntry | null>(null)
  const [renaming, setRenaming] = React.useState<Renaming | null>(null)
  const [shownDots, toggleDot] = useShownDots(workspaceId)
  const [dotNames, setDotNames] = React.useState<ReadonlySet<string>>(new Set())
  const openFile = useOpenFile(store)

  const attempt = async (action: Promise<unknown>) => {
    try {
      await action
    } catch (err) {
      toast.error(errorText(err))
    }
  }
  const warnOf = (failed: string[]) => {
    if (failed.length > 0) toast.warning(t('sonjjFiles.linksNotUpdated'), { description: failed.map(nameOf).join(', ') })
  }
  const rename = async ({ entry, to }: Pick<Renaming, 'entry' | 'to'>, updatesLinks: boolean) => {
    warnOf(await store.rename(entry.path, to, updatesLinks))
    if (to.folder === undefined) return
    if (to.folder !== root) store.toggleFolder(to.folder, true)
    // Dropped in the wrong place easily
    const undo = () => void attempt(store.rename(`${to.folder}/${entry.name}`, { name: entry.name, folder: folderOf(entry.path) }, updatesLinks).then(warnOf))
    toast.success(t('sonjjFiles.moved', { name: entry.name, to: nameOf(to.folder) }), { action: { label: t('sonjjFiles.undo'), onClick: undo } })
  }
  const startRename = async (entry: FileEntry, to: Destination) => {
    const { links, notes, partial } = await store.linksTo(entry.path, to)
    if (partial) toast.warning(t('sonjjFiles.partialLinks'))
    if (links > 0) setRenaming({ entry, to, links, notes })
    else await rename({ entry, to }, false)
  }
  const submitName = (naming: Naming, name: string) => {
    setNaming(null)
    if (naming.kind === 'rename') {
      if (name.trim() !== naming.entry.name) void attempt(startRename(naming.entry, { name: name.trim() }))
      return
    }
    // A note needs no extension typed, as in other note apps
    const full = naming.kind === 'file' && !name.trim().includes('.') ? `${name.trim()}.md` : name
    void attempt(store.create(naming.folder, full, naming.kind))
  }

  const trash = async (entry: FileEntry) => {
    const unsaved = await store.trash(entry.path)
    if (unsaved) toast.error(t('sonjjFiles.unsavedTitle', { name: nameOf(unsaved.state.path) }))
  }

  const addToChat = useAddToChat(store)
  const { actions: changes, dialogs: changesDialogs } = useChangesActions(store, root)
  const latest = React.useRef({ openFile, addToChat, changes, move: startRename })
  latest.current = { openFile, addToChat, changes, move: startRename }
  // The same object until something in it changes, for the rows not to be drawn again
  const tree = React.useMemo<Tree>(() => ({
    store,
    shownDots,
    onDotNames: names => setDotNames(known => names.every(item => known.has(item)) ? known : new Set([...known, ...names])),
    open: (path, place) => void latest.current.openFile(path, place),
    show: path => void openInBrowser(path, workspaceId).catch(err => toast.error(t('sonjjFiles.openFailed'), { description: errorText(err) })),
    startNaming: setNaming,
    startTrash: setTrashing,
    addToChat: entry => void latest.current.addToChat(entry),
    changes: {
      show: path => latest.current.changes.show(path),
      commit: path => latest.current.changes.commit(path),
      discard: path => latest.current.changes.discard(path),
    },
    move: (entry, folder) => void latest.current.move(entry, { name: entry.name, folder }).catch(err => toast.error(errorText(err))),
    reveal: isRemote || window.electronAPI.getRuntimeEnvironment() === 'web' ? null : path => void window.electronAPI.showInFolder(path),
  }), [store, shownDots, isRemote, workspaceId, t])
  const dialogs = (
    <>
      {changesDialogs}
      <NameDialog naming={naming} onSubmit={submitName} onClose={() => setNaming(null)} />
      {renaming && (
        <ConfirmDialog
          title={renaming.to.folder === undefined
            ? t('sonjjFiles.renameTitle', { name: renaming.entry.name, to: renaming.to.name })
            : t('sonjjFiles.moveTitle', { name: renaming.entry.name, to: nameOf(renaming.to.folder) })}
          description={t('sonjjFiles.renameDesc', { links: renaming.links, notes: renaming.notes })}
          action={t(renaming.to.folder === undefined ? 'sonjjFiles.renameAndUpdate' : 'sonjjFiles.moveAndUpdate')}
          danger={false}
          other={{ action: t(renaming.to.folder === undefined ? 'sonjjFiles.renameOnly' : 'sonjjFiles.moveOnly'), onConfirm: () => void attempt(rename(renaming, false)) }}
          onConfirm={() => void attempt(rename(renaming, true))}
          onClose={() => setRenaming(null)}
        />
      )}
      {trashing && (
        <ConfirmDialog
          title={t('sonjjFiles.trashTitle', { name: trashing.name })}
          description={t('sonjjFiles.trashDesc')}
          action={t('sonjjFiles.trash')}
          onConfirm={() => void attempt(trash(trashing))}
          onClose={() => setTrashing(null)}
        />
      )}
    </>
  )
  return { tree, dotNames, toggleDot, dialogs }
}

function Files({ store, workspaceId, isRemote, compensateForStoplight }: {
  store: FilesStore
  workspaceId: string
  isRemote: boolean
  compensateForStoplight: boolean
}) {
  const { t } = useTranslation()
  const { root, error } = useRoot(store)
  const { tree, dotNames, toggleDot, dialogs } = useTree(store, workspaceId, isRemote, root?.path)
  const { shownDots } = tree
  const shares = useAtomValue(sharesAtom)
  const setSharing = useSetAtom(sharingAtom)
  const rootShare = root ? shareOf(shares, root.path) : null
  const query = useSelected(store, state => state.query)
  const dotList = [...new Set([...dotNames, ...shownDots])].sort()

  return (
    <>
      <PanelHeader
        title={root?.name ?? t('sonjjFiles.files')}
        compensateForStoplight={compensateForStoplight}
        actions={
          <>
            {root && (
              <>
                <NewButton folder={root.path} tree={tree} />
                {dotList.length > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <HeaderIconButton icon={<Eye className="h-4 w-4" />} aria-label={t('sonjjFiles.showHidden')} />
                    </DropdownMenuTrigger>
                    <StyledDropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
                      <div className="px-2 py-1 text-label-sm text-tertiary">{t('sonjjFiles.showHidden')}</div>
                      {dotList.map(item => (
                        <DropdownMenuCheckboxItem
                          key={item}
                          checked={shownDots.has(item)}
                          onCheckedChange={() => { store.unreveal(); toggleDot(item) }}
                          // Several can be picked in one go
                          onSelect={event => event.preventDefault()}
                        >
                          {item}
                        </DropdownMenuCheckboxItem>
                      ))}
                    </StyledDropdownMenuContent>
                  </DropdownMenu>
                )}
                {rootShare && (
                  <HeaderIconButton
                    className={cn(['problem', 'conflicts', 'offline'].includes(standingOf(rootShare)) && 'text-info hover:text-info')}
                    icon={<Users className="h-4 w-4" />}
                    tooltip={t(`sonjjTeam.is.${standingOf(rootShare)}`)}
                    onClick={() => setSharing({ path: root.path, name: root.name })}
                  />
                )}
                <HeaderIconButton icon={<Waypoints className="h-4 w-4" />} tooltip={t('sonjjFiles.graph')} onClick={() => store.showGraph({ folder: null, around: false })} />
                <HeaderIconButton icon={<RefreshCw className="h-3.5 w-3.5" />} tooltip={t('common.refresh')} onClick={() => void store.refresh()} />
              </>
            )}
          </>
        }
      />
      {root && <FileSearch store={store} query={query} onQuery={query => store.setQuery(query)} onOpen={tree.open} />}
      {root ? !query.trim() && (
        <WholeFolder path={root.path} name={root.name} tree={tree} />
      ) : (error || root === null) && (
        <div className="flex flex-col items-start gap-3 px-4 py-2 text-label text-secondary">
          {error ?? t('sonjjFiles.noFolder')}
          {!error && <Button size="sm" variant="secondary" onClick={() => navigate(routes.view.settings('workspace'))}>{t('sonjjFiles.openSettings')}</Button>}
        </div>
      )}
      {root && !query.trim() && <GitPanel files={store} root={root.path} />}
      {dialogs}
    </>
  )
}

/** Keeps what is typed to itself, so the tree is not drawn again with every key. */
function NameDialog({ naming, onSubmit, onClose }: { naming: Naming | null; onSubmit: (naming: Naming, name: string) => void; onClose: () => void }) {
  const { t } = useTranslation()
  const [name, setName] = React.useState('')
  React.useLayoutEffect(() => { if (naming) setName(naming.kind === 'rename' ? naming.entry.name : '') }, [naming])
  return (
    <RenameDialog
      open={naming !== null}
      onOpenChange={isOpen => !isOpen && onClose()}
      title={t(naming?.kind === 'rename' ? 'common.rename' : naming?.kind === 'folder' ? 'sonjjFiles.newFolder' : 'sonjjFiles.newFile')}
      value={name}
      onValueChange={setName}
      onSubmit={() => { if (naming) onSubmit(naming, name) }}
    />
  )
}

/** A new file or folder, at the top of a tree */
export function NewButton({ folder, tree }: { folder: string; tree: Tree }) {
  const { t } = useTranslation()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <HeaderIconButton icon={<Plus className="h-4 w-4" />} aria-label={t('sonjjFiles.new')} />
      </DropdownMenuTrigger>
      <StyledDropdownMenuContent align="end">
        <StyledDropdownMenuItem onSelect={() => tree.startNaming({ kind: 'file', folder })}>
          <FilePlus className="h-3.5 w-3.5" />{t('sonjjFiles.newFile')}
        </StyledDropdownMenuItem>
        <StyledDropdownMenuItem onSelect={() => tree.startNaming({ kind: 'folder', folder })}>
          <FolderPlus className="h-3.5 w-3.5" />{t('sonjjFiles.newFolder')}
        </StyledDropdownMenuItem>
      </StyledDropdownMenuContent>
    </DropdownMenu>
  )
}

function NewItems({ folder, tree }: { folder: string; tree: Tree }) {
  const { t } = useTranslation()
  return (
    <>
      <StyledContextMenuItem onSelect={() => tree.startNaming({ kind: 'file', folder })}>
        <FilePlus className="h-3.5 w-3.5" />{t('sonjjFiles.newFile')}
      </StyledContextMenuItem>
      <StyledContextMenuItem onSelect={() => tree.startNaming({ kind: 'folder', folder })}>
        <FolderPlus className="h-3.5 w-3.5" />{t('sonjjFiles.newFolder')}
      </StyledContextMenuItem>
    </>
  )
}

/** Nothing where the computer with the folder cannot share */
function ShareItem({ path, name }: { path: string; name: string }) {
  const { t } = useTranslation()
  const shares = useAtomValue(sharesAtom)
  const setSharing = useSetAtom(sharingAtom)
  if (!shares) return null
  return <StyledContextMenuItem onSelect={() => setSharing({ path, name })}><Users className="h-3.5 w-3.5" />{t('sonjjTeam.share')}</StyledContextMenuItem>
}

/** A folder with all that is in it, and the menu of the folder itself. `known`: what is in it, when that was read already */
export function WholeFolder({ path, name, tree, known }: { path: string; name: string; tree: Tree; known?: FileEntry[] }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <RootFolder path={path} tree={tree} known={known} />
      </ContextMenuTrigger>
      <StyledContextMenuContent>
        <ChangesMenuItems files={tree.store} path={path} isFolder actions={tree.changes} />
        <NewItems folder={path} tree={tree} />
        <ShareItem path={path} name={name} />
      </StyledContextMenuContent>
    </ContextMenu>
  )
}

/** `props`: the menu's, which opens on it. What is around it may set `--tree-left`, `--tree-gap` and `--tree-text` to line it up */
const RootFolder = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'> & { path: string; tree: Tree; known?: FileEntry[] }>(function RootFolder({ path, tree, known, ...props }, ref) {
  const { isOver, handlers } = useDropFolder(path, tree.move)
  return (
    <div {...props} {...handlers} ref={ref} className={cn('min-h-0 flex-1 overflow-y-auto overflow-x-hidden pl-(--tree-left,8px) pr-2 pb-4', isOver && 'bg-fill-hover')}>
      <Folder path={path} tree={tree} known={known} />
    </div>
  )
})

/** What is in a folder, read when it is opened. */
const Folder = React.memo(function Folder({ path, tree, known }: { path: string; tree: Tree; known?: FileEntry[] }) {
  const { t } = useTranslation()
  const { store, shownDots, onDotNames } = tree
  const looks = useSelected(store, state => state.looks)
  const [entries, setEntries] = React.useState<FileEntry[] | null>(known ?? null)
  const [error, setError] = React.useState<string | null>(null)
  const revealed = useSelected(store, state => state.revealed?.path ?? null)

  React.useEffect(() => {
    let stale = false
    store.api('list', { path }).then(
      found => {
        if (stale) return
        // The same rows as before are not drawn again
        setEntries(known => {
          const before = new Map(known?.map(entry => [entry.path, entry]))
          return found.map(entry => before.get(entry.path)?.kind === entry.kind ? before.get(entry.path)! : entry)
        })
        setError(null)
        onDotNames(found.map(entry => entry.name).filter(name => name.startsWith('.')))
      },
      err => { if (!stale) setError(errorText(err)) },
    )
    return () => { stale = true }
  }, [store, path, looks, onDotNames])

  if (error) return <p className="py-1 pl-(--tree-text,8px) pr-2 text-label-sm text-tertiary [overflow-wrap:anywhere]">{error}</p>
  if (!entries) return null
  const visible = entries.filter(entry => !entry.name.startsWith('.') || shownDots.has(entry.name) || (revealed !== null && isIn(revealed, entry.path)))
  if (visible.length === 0) return <p className="py-1 pl-(--tree-text,8px) pr-2 text-label-sm text-tertiary">{t('sonjjFiles.emptyFolder')}</p>
  return visible.map(entry => <Item key={entry.path} entry={entry} tree={tree} />)
})

const Item = React.memo(function Item({ entry, tree }: { entry: FileEntry; tree: Tree }) {
  const { t } = useTranslation()
  const { store, reveal } = tree
  const isFolder = entry.kind === 'folder'
  const isPage = !isFolder && isWebPage(entry.path) && hasBrowser()
  const isOpen = useSelected(store, state => isFolder && state.expanded.has(entry.path))
  const holdsActive = useSelected(store, ({ active }) => !!active && (isFolder ? !isOpen && isIn(active.state.path, entry.path) : active.state.path === entry.path))
  const revealed = useSelected(store, state => isFolder && state.revealed?.isMarked && state.revealed.path === entry.path ? state.revealed : null)
  const button = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => { if (revealed) button.current?.scrollIntoView({ block: 'nearest' }) }, [revealed])
  const mark = useMark(store, entry.path)
  const isShared = shareOf(useAtomValue(sharesAtom), entry.path) !== null && isFolder
  const { isOver, handlers } = useDropFolder(isFolder ? entry.path : null, tree.move, isOpen ? undefined : () => store.toggleFolder(entry.path, true))

  return (
    <div {...handlers} className={cn('rounded-md', isOver && 'bg-accent/15')}>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <button
            ref={button}
            type="button"
            {...dragSource(entry)}
            title={entry.path}
            aria-expanded={isFolder ? isOpen : undefined}
            onClick={() => isFolder ? store.toggleFolder(entry.path) : isPage ? tree.show(entry.path) : tree.open(entry.path)}
            className={cn(
              'flex h-7 w-full min-w-0 items-center gap-(--tree-gap,4px) rounded-md px-1.5 text-left text-label outline-none',
              'hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring data-[state=open]:bg-fill-hover',
              holdsActive || revealed ? 'bg-fill-selected text-foreground' : 'text-secondary',
            )}
          >
            <ChevronRight className={cn('size-3.5 shrink-0 text-tertiary transition-transform duration-micro', isOpen && 'rotate-90', !isFolder && 'invisible')} />
            <span className={cn('min-w-0 flex-1 truncate', mark?.color, mark && isFolder && 'font-medium')}>{isFolder ? entry.name : entry.name.replace(/\.md$/i, '')}</span>
            {isShared && <Users aria-label={t('sonjjTeam.isShared')} className="size-3.5 shrink-0 text-tertiary" />}
            {mark && (
              <span className={cn('grid w-4 shrink-0 place-items-center text-label-sm font-medium', mark.color)}>
                {isFolder ? <span className="size-2 rounded-full bg-current" /> : mark.letter}
              </span>
            )}
          </button>
        </ContextMenuTrigger>
        <StyledContextMenuContent>
          <NewItems folder={isFolder ? entry.path : folderOf(entry.path)} tree={tree} />
          <StyledContextMenuSeparator />
          <ChangesMenuItems files={store} path={entry.path} isFolder={isFolder} actions={tree.changes} />
          {!isFolder && canOpenInBrowser(entry.path) && (
            <StyledContextMenuItem onSelect={() => tree.show(entry.path)}>
              <Globe className="h-3.5 w-3.5" />{t('sonjjFiles.openInBrowser')}
            </StyledContextMenuItem>
          )}
          {isPage && (
            <StyledContextMenuItem onSelect={() => tree.open(entry.path)}>
              <Code className="h-3.5 w-3.5" />{t('sonjjFiles.editCode')}
            </StyledContextMenuItem>
          )}
          <StyledContextMenuItem onSelect={() => tree.addToChat(entry)}>
            <MessageSquarePlus className="h-3.5 w-3.5" />{t('sonjjFiles.addToChat')}
          </StyledContextMenuItem>
          <StyledContextMenuItem onSelect={() => tree.startNaming({ kind: 'rename', entry })}>
            <Pencil className="h-3.5 w-3.5" />{t('common.rename')}
          </StyledContextMenuItem>
          <StyledContextMenuItem onSelect={() => void navigator.clipboard.writeText(entry.path)}>
            <Copy className="h-3.5 w-3.5" />{t('common.copyPath')}
          </StyledContextMenuItem>
          {isFolder && (
            <StyledContextMenuItem onSelect={() => store.showGraph({ folder: entry.path, around: false })}>
              <Waypoints className="h-3.5 w-3.5" />{t('sonjjFiles.graphOfFolder')}
            </StyledContextMenuItem>
          )}
          {isFolder && <ShareItem path={entry.path} name={entry.name} />}
          <HistoryMenuItem files={store} path={entry.path} />
          {reveal && (
            <StyledContextMenuItem onSelect={() => reveal(entry.path)}>
              <FolderOpen className="h-3.5 w-3.5" />{t('chat.showInFileManager', { fileManager: getFileManagerName() })}
            </StyledContextMenuItem>
          )}
          <StyledContextMenuSeparator />
          <StyledContextMenuItem variant="destructive" onSelect={() => tree.startTrash(entry)}>
            <Trash2 className="h-3.5 w-3.5" />{t('sonjjFiles.trash')}
          </StyledContextMenuItem>
        </StyledContextMenuContent>
      </ContextMenu>
      {isOpen && (
        <div className="ml-[13px] border-l border-subtle pl-1">
          <Folder path={entry.path} tree={tree} />
        </div>
      )}
    </div>
  )
})
