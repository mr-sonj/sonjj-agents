/** Below the chats: the folder the chat on screen works in, so that going from chat to chat shows the files of each. */

import * as React from 'react'
import { useAtomValue } from 'jotai'
import { ChevronRight, Folder, FolderOpen, FolderTree } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { FileEntry } from '@craft-agent/shared/sonjj/files/types'
import { focusedSessionIdAtom } from '@/atoms/panel-stack'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { HorizontalResizeHandle } from '@/components/ui/horizontal-resize-handle'
import { useActiveWorkspace } from '@/context/AppShellContext'
import { isSessionsNavigation, useNavigationState } from '@/contexts/NavigationContext'
import { cn } from '@/lib/utils'
import { ChangesBar, gitStore } from '@/sonjj/git'
import { useNoteTasks } from '../note-tasks/store'
import { belongsIn, chatFolderIn, foldersAbove } from './chat-folder'
import { NewButton, useRoot, useTree, WholeFolder } from './FilesNavigator'
import { listTabAtom, shownTab } from './list-tab'
import { nameOf, tidyPath } from './paths'
import { showShownTree, type FilesStore } from './store'
import { useFilesStore, useSelected } from './use-files'

const HEIGHT_KEY = 'sonjj-files-chat-height'
const CLOSED_KEY = 'sonjj-files-chat-closed'
const USUAL_HEIGHT = 260
const MIN_HEIGHT = 128

/** The arrows are below the icons of the chats, and the names below their names */
const AS_CHATS = { '--tree-left': '11px', '--tree-gap': '11px', '--tree-text': '31px' } as React.CSSProperties

/** At the end of the list column, and only there with the chats. */
export function ChatFiles() {
  const store = useFilesStore()
  const workspace = useActiveWorkspace()
  const { settings } = useNoteTasks(workspace?.id ?? null)
  const sessionId = useAtomValue(focusedSessionIdAtom)
  const folder = useAtomValue(sessionMetaMapAtom).get(sessionId ?? '')?.workingDirectory
  const picked = useAtomValue(listTabAtom)
  const navState = useNavigationState()
  if (!isSessionsNavigation(navState)) return null
  const tab = shownTab(picked, !!settings?.enabled, navState.filter.kind === 'automationRuns')
  if (tab !== 'chats' || !store || !workspace) return null
  return <Panel key={workspace.id} store={store} workspaceId={workspace.id} isRemote={!!workspace.remoteServer} sessionId={sessionId} folder={folder} />
}

interface ChatPlace {
  folder: string
  /** As the tree has it; null when it is not in there */
  path: string | null
  /** What is in it, for the panel to have its height at once */
  entries?: FileEntry[]
}

/** Undefined until it is known. The last answer, of another folder, stays while the next is looked for. */
function usePlace(store: FilesStore, root: string | undefined, folder: string | undefined): ChatPlace | undefined {
  const looks = useSelected(store, state => state.looks)
  const [place, setPlace] = React.useState<ChatPlace>()
  const shown = React.useRef(place)
  shown.current = place
  React.useEffect(() => {
    if (!root || !folder) return
    let stale = false
    const find = async () => {
      const path = await chatFolderIn(store, root, folder)
      const { current } = shown
      if (current?.folder === folder && current.path === path) return current
      // When it cannot be read, the tree says why
      const entries = path === null || path === root ? undefined : await store.api('list', { path }).catch(() => undefined)
      return { folder, path, entries }
    }
    find().then(
      found => { if (!stale) setPlace(found) },
      // No answer: the next look at the disk asks again. Until then the files of another chat must not pass for those of this one
      () => { if (!stale) setPlace(known => known?.folder === folder ? known : undefined) },
    )
    return () => { stale = true }
  }, [store, root, folder, looks])
  return place
}

/** The panel takes its room from the list above it: a chat it would hide, as the one just picked, is moved out of its way. */
function useKeepInSight(sessionId: string | null) {
  const id = React.useRef(sessionId)
  id.current = sessionId
  const observer = React.useRef<ResizeObserver>()
  return React.useCallback((panel: HTMLDivElement | null) => {
    observer.current?.disconnect()
    if (!panel) return
    let before = 0
    observer.current = new ResizeObserver(() => {
      const { top, height } = panel.getBoundingClientRect()
      const grown = height - before
      before = height
      const row = grown > 0 && document.getElementById(`item-${id.current}`)
      if (!row) return
      const { bottom } = row.getBoundingClientRect()
      // One further down was out of sight before, as the user left it
      if (bottom > top && bottom <= top + grown + 1) row.scrollIntoView({ block: 'nearest' })
    })
    observer.current.observe(panel)
  }, [])
}

function Panel({ store, workspaceId, isRemote, sessionId, folder }: {
  store: FilesStore
  workspaceId: string
  isRemote: boolean
  sessionId: string | null
  folder: string | undefined
}) {
  const { t } = useTranslation()
  const { root } = useRoot(store)
  const place = usePlace(store, root?.path, folder)
  const { tree, dialogs } = useTree(store, workspaceId, isRemote, root?.path)
  const [isClosed, setClosed] = React.useState(() => localStorage.getItem(CLOSED_KEY) === 'true')
  const [height, setHeight] = React.useState(() => Number(localStorage.getItem(HEIGHT_KEY)) || USUAL_HEIGHT)
  const panel = React.useRef<HTMLDivElement | null>(null)
  const keepInSight = useKeepInSight(sessionId)
  const setPanel = React.useCallback((element: HTMLDivElement | null) => {
    panel.current = element
    keepInSight(element)
  }, [keepInSight])
  const resize = React.useCallback((down: number) => {
    // What is on screen: a low window, or a folder with little in it, shows less than was asked for
    const now = panel.current?.offsetHeight ?? USUAL_HEIGHT
    const wanted = Math.max(MIN_HEIGHT, now - down)
    setHeight(known => {
      // Made larger than what is in it: that says nothing about other folders
      const next = down < 0 ? Math.max(known, wanted) : wanted
      // The handle does not always say when the drag ends
      localStorage.setItem(HEIGHT_KEY, String(next))
      return next
    })
  }, [])

  // Still the folder of the chat before: to be seen, so that nothing jumps, but not to be changed by mistake
  const isStale = place?.folder !== folder
  React.useLayoutEffect(() => { if (panel.current) panel.current.inert = isStale })

  // Undefined while it is looked for: then the colors stay as they are
  const gitFolder = !root || (folder && isStale) ? undefined : !folder || place?.path === root.path ? null : place?.path
  React.useEffect(() => { if (gitFolder !== undefined) gitStore(store).setFolder(gitFolder) }, [store, gitFolder])

  // A chat in the workspace's own folder, as a new one is, has nothing that the Files tab does not show.
  // A question about a rename may still come up, from the chat before
  if (!root || !folder || !place || place.path === root.path) return <>{null}{dialogs}</>
  const { path } = place
  const above = path === null ? '' : foldersAbove(path, root.path)
  const toggle = () => {
    localStorage.setItem(CLOSED_KEY, String(!isClosed))
    setClosed(!isClosed)
  }
  const showInFiles = (path: string) => {
    store.reveal(path, root.path)
    showShownTree()
  }

  return (
    <>
      <div ref={setPanel} className={cn('flex shrink-0 flex-col bg-foreground/5 transition-opacity', isStale && 'opacity-50 delay-200')} style={{ ...AS_CHATS, maxHeight: isClosed || path === null ? '70%' : `min(${height}px, 70%)` }}>
        {isClosed || path === null ? <div className="h-px shrink-0 bg-border" /> : <HorizontalResizeHandle onResize={resize} />}
        <div className="flex shrink-0 items-center gap-1 py-1 pl-2.5 pr-2">
          <button
            type="button"
            aria-expanded={!isClosed}
            title={path ?? place.folder}
            onClick={toggle}
            className="group flex h-7 min-w-0 flex-1 items-center gap-2.5 rounded-md px-1.5 text-left text-label font-medium outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {/* One icon, as a chat has; the arrow says what a click does */}
            <span className="grid size-4 shrink-0 place-items-center text-secondary">
              {isClosed ? <Folder className="size-4 group-hover:hidden group-focus-visible:hidden" /> : <FolderOpen className="size-4 group-hover:hidden group-focus-visible:hidden" />}
              <ChevronRight className={cn('hidden size-3.5 group-hover:block group-focus-visible:block', !isClosed && 'rotate-90')} />
            </span>
            <span className={cn('truncate', above && 'max-w-[70%] shrink-0')}>{nameOf(path ?? tidyPath(place.folder)) || place.folder}</span>
            {above && <span className="min-w-0 flex-1 truncate text-label-sm font-normal text-tertiary">{above}</span>}
          </button>
          {path !== null && !isClosed && <NewButton folder={path} tree={tree} />}
          {path !== null && <HeaderIconButton icon={<FolderTree className="h-3.5 w-3.5" />} tooltip={t('sonjjFiles.showInFiles')} onClick={() => showInFiles(path)} />}
        </div>
        {!isClosed && (path === null
          ? <p className="pb-3 pl-[42px] pr-4 text-label-sm text-tertiary [overflow-wrap:anywhere]">{t(belongsIn(root.path, place.folder) ? 'sonjjFiles.chatFolderGone' : 'sonjjFiles.chatElsewhere', { folder: place.folder })}</p>
          : <WholeFolder key={path} path={path} name={nameOf(path)} tree={tree} known={place.entries} />)}
        {!isClosed && path !== null && <ChangesBar files={store} path={path} actions={tree.changes} />}
      </div>
      {dialogs}
    </>
  )
}
