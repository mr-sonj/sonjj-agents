/** The open files, as tabs between the list and the chat. */

import * as React from 'react'
import { atom, useSetAtom } from 'jotai'
import { ChevronLeft, CopyX, MessageSquarePlus, Waypoints, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { useDismissibleLayerRegistry } from '@/context/DismissibleLayerContext'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from './ConfirmDialog'
import { FileTab } from './FileTab'
import type { OpenFile } from './open-file'
import { GraphTab } from './graph/GraphTab'
import { isMarkdown, nameOf } from './paths'
import { QuickOpen } from './QuickOpen'
import { useShowFiles } from './show-files'
import { setShownStore, type FilesStore } from './store'
import { useAddToChat } from './use-add-to-chat'
import { useDiskChanges, useFilesState, useFilesStore, useSelected } from './use-files'

const WIDTH_KEY = 'sonjj-files-pane-width'
const MIN_WIDTH = 320

/** The pane stands between the list and the first chat, which are one card without it. */
export const filePaneBetweenAtom = atom(false)

export function FilePane({ isCompact }: { isCompact: boolean }) {
  const store = useFilesStore()
  return store && <><DiskChanges store={store} isCompact={isCompact} /><QuickOpen store={store} /><Pane store={store} isCompact={isCompact} /></>
}

/** On its own: it is drawn again with every change of any chat. */
function DiskChanges({ store, isCompact }: { store: FilesStore; isCompact: boolean }) {
  useDiskChanges(store)
  const showFiles = useShowFiles(isCompact)
  React.useEffect(() => {
    setShownStore(store, showFiles)
    return () => setShownStore(null)
  }, [store, showFiles])
  return null
}

const Pane = React.memo(function Pane({ store, isCompact }: { store: FilesStore; isCompact: boolean }) {
  const { t } = useTranslation()
  const { tabs, active: activeTab, graph, graphShown, covering } = useFilesState(store)
  // The graph is over it
  const active = graphShown ? null : activeTab
  const [width, setWidth] = React.useState(() => Number(localStorage.getItem(WIDTH_KEY)) || 520)
  const [unsaved, setUnsaved] = React.useState<OpenFile[]>([])
  const [focused, setFocused] = React.useState(false)
  const section = React.useRef<HTMLElement>(null)
  const { registerLayer } = useDismissibleLayerRegistry()
  const addToChat = useAddToChat(store)
  const isShown = (tabs.length > 0 || graph !== null) && (!isCompact || covering)

  const setBetween = useSetAtom(filePaneBetweenAtom)
  React.useLayoutEffect(() => {
    if (!isShown || isCompact) return
    setBetween(true)
    return () => setBetween(false)
  }, [isShown, isCompact, setBetween])

  // With many chats open the row scrolls sideways, and the file may be out of sight
  React.useEffect(() => {
    if (isShown && !isCompact) section.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [isShown, isCompact, active, graphShown])

  const close = React.useCallback(async (tab: OpenFile) => {
    if (await store.close(tab)) {
      // On to the next file, unless the user went elsewhere while it was saved
      const at = document.activeElement
      const next = store.state.active
      if (next && !store.state.graphShown && (!at || at === document.body || section.current?.contains(at))) store.show(next)
      return
    }
    store.show(tab)
    setUnsaved([tab])
  }, [store])

  const closeAll = async () => {
    const left = await store.closeAll()
    if (left.length === 0) return
    store.show(left[0]!)
    setUnsaved(left)
  }

  // Watched on the document: when the focused button goes away with its banner, no blur is told
  React.useEffect(() => {
    const look = (event: Event) => setFocused(!!section.current?.contains(event.target as Node))
    document.addEventListener('focusin', look)
    document.addEventListener('pointerdown', look, true)
    return () => {
      document.removeEventListener('focusin', look)
      document.removeEventListener('pointerdown', look, true)
    }
  }, [])

  // ⌘W closes the tab instead of the chat while the focus is in here; Escape does nothing
  React.useEffect(() => {
    if (!focused || !isShown || !(active || graphShown)) return
    return registerLayer({ id: 'sonjj-files', type: 'custom', close: () => active ? void close(active) : store.closeGraph(), canBack: () => true, back: () => true })
  }, [focused, active, graphShown, isShown, close, registerLayer, store])

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const handle = event.currentTarget
    const { left } = handle.parentElement!.getBoundingClientRect()
    let next = width
    handle.setPointerCapture(event.pointerId)
    handle.onpointermove = move => setWidth(next = Math.max(MIN_WIDTH, move.clientX - left))
    handle.onlostpointercapture = () => {
      handle.onpointermove = null
      localStorage.setItem(WIDTH_KEY, String(Math.round(next)))
    }
  }

  if (!isShown) return null
  const graphTitle = graph?.around && activeTab && isMarkdown(activeTab.state.path)
    ? t('sonjjFiles.graphOf', { name: nameOf(activeTab.state.path).replace(/\.md$/i, '') })
    : graph?.folder ? t('sonjjFiles.graphOf', { name: nameOf(graph.folder) }) : t('sonjjFiles.graph')
  return (
    <section
      ref={section}
      data-panel-role="files"
      aria-label={t('sonjjFiles.files')}
      onBlur={event => setFocused(event.currentTarget.contains(event.relatedTarget))}
      className={cn('z-panel flex h-full flex-col bg-paper', isCompact ? 'absolute inset-0 z-[60]' : 'relative shrink rounded-xl shadow-elev-0')}
      // Gives way before the chats do: they are already at their smallest when this shrinks
      style={isCompact ? undefined : { width, minWidth: MIN_WIDTH, maxWidth: '60%' }}
    >
      {!isCompact && <div onPointerDown={startResize} className="absolute inset-y-0 -right-[7px] z-10 w-2 cursor-col-resize touch-none hover:bg-fill-hover" />}
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-subtle px-2">
        {isCompact && <HeaderIconButton icon={<ChevronLeft className="h-4 w-4" />} tooltip={t('common.back')} onClick={() => store.uncover()} />}
        <div role="tablist" className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
          {graph && (
            <TabFrame title={graphTitle} isActive={graphShown} onShow={() => store.showGraph()} onClose={() => store.closeGraph()}>
              <Waypoints className="mr-1 inline size-3.5 align-[-2px]" />{graphTitle}
            </TabFrame>
          )}
          {tabs.map(tab => <TabButton key={tabKey(tab)} tab={tab} isActive={tab === active} onShow={() => store.show(tab)} onClose={() => void close(tab)} />)}
        </div>
        {active && isMarkdown(active.state.path) && (
          <HeaderIconButton
            icon={<Waypoints className="h-4 w-4" />}
            tooltip={t('sonjjFiles.graphLocal')}
            onClick={() => store.showGraph({ folder: graph?.folder ?? null, around: true })}
          />
        )}
        {active && (
          <HeaderIconButton
            icon={<MessageSquarePlus className="h-4 w-4" />}
            tooltip={t('sonjjFiles.addToChat')}
            onClick={() => void addToChat({ path: active.state.path, kind: 'file' })}
          />
        )}
        <HeaderIconButton icon={<CopyX className="h-4 w-4" />} tooltip={t('sonjjFiles.closeAll')} onClick={() => void closeAll()} />
      </div>
      {/* Every tab stays once it was shown, for its undo history and place in the text */}
      {tabs.filter(store.wasShown).map(tab => <FileTab key={tabKey(tab)} file={tab} store={store} isActive={tab === active} isCompact={isCompact} />)}

      {graph && <GraphTab key={tabKey(store)} store={store} scope={graph} isActive={graphShown} isCompact={isCompact} />}

      {unsaved.length > 0 && (
        <ConfirmDialog
          title={t('sonjjFiles.unsavedTitle', { name: unsaved.map(tab => nameOf(tab.state.path)).join(', ') })}
          description={t('sonjjFiles.unsavedDesc')}
          action={t('sonjjFiles.closeAnyway')}
          onConfirm={() => store.drop(unsaved)}
          onClose={() => setUnsaved([])}
        />
      )}
    </section>
  )
})

const keys = new WeakMap<object, number>()
let lastKey = 0

/** Not the path: a renamed file keeps its editor. */
function tabKey(tab: OpenFile | FilesStore): number {
  if (!keys.has(tab)) keys.set(tab, ++lastKey)
  return keys.get(tab)!
}

function TabButton({ tab, isActive, onShow, onClose }: { tab: OpenFile; isActive: boolean; onShow: () => void; onClose: () => void }) {
  const path = useSelected(tab, state => state.path)
  const dirty = useSelected(tab, state => state.dirty)
  return <TabFrame title={path} dirty={dirty} isActive={isActive} onShow={onShow} onClose={onClose}>{nameOf(path)}</TabFrame>
}

function TabFrame({ title, dirty = false, isActive, onShow, onClose, children }: {
  title: string
  dirty?: boolean
  isActive: boolean
  onShow: () => void
  onClose: () => void
  children: React.ReactNode
}) {
  const { t } = useTranslation()
  const ref = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => { if (isActive) ref.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' }) }, [isActive])
  return (
    <div
      ref={ref}
      title={title}
      onAuxClick={event => event.button === 1 && onClose()}
      className={cn('group flex h-7 max-w-48 shrink-0 items-center rounded-md pr-1 text-label-sm', isActive ? 'bg-fill-selected text-foreground' : 'text-secondary hover:bg-fill-hover')}
    >
      <button type="button" role="tab" aria-selected={isActive} onClick={onShow} className="h-full min-w-0 truncate pl-2.5 pr-1">{children}</button>
      <button type="button" aria-label={t('common.close')} onClick={onClose} className="relative grid size-5 shrink-0 place-items-center rounded-sm text-tertiary hover:bg-fill-hover hover:text-foreground">
        {dirty && <span className="absolute size-1.5 rounded-full bg-current group-hover:hidden" />}
        <X className={cn('size-3', dirty && 'invisible group-hover:visible')} />
      </button>
    </div>
  )
}
