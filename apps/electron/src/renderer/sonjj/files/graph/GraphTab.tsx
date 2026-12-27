/** The notes and the links between them, as in Obsidian: of every folder, of one, or around the note that is open. */

import * as React from 'react'
import { ChevronDown, ChevronRight, Copy, FileText, MessageSquarePlus, Settings, WandSparkles, Waypoints } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { GraphNode, NoteGraph } from '@craft-agent/shared/sonjj/files/types'
import { Button } from '@/components/ui/button'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ContextMenu, ContextMenuTrigger, StyledContextMenuContent, StyledContextMenuItem } from '@/components/ui/styled-context-menu'
import { useAppShellContext } from '@/context/AppShellContext'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from '../ConfirmDialog'
import { folderOf, isIn, isMarkdown, nameOf } from '../paths'
import { useShowFiles } from '../show-files'
import type { FilesStore, GraphScope } from '../store'
import { useAddToChat } from '../use-add-to-chat'
import { errorText, useOpenFile, useSelected } from '../use-files'
import { GraphCanvas, type GraphView } from './GraphCanvas'
import type { Point } from './layout'
import { around, colorsOf, foldersOf, found, ofKinds, isSameGraph, tagsOf, titleOf, unfolded, withoutOrphans, type GraphFolder } from './parts'
import { plain } from './query'
import { SettingsPanel } from './SettingsPanel'
import { DEFAULTS, obsidianSettings, savedSettings, saveSettings, type GraphSettings } from './settings'
import { newStand } from './stand'

const MAX_LISTED = 300

export function GraphTab({ store, scope, isActive, isCompact }: { store: FilesStore; scope: GraphScope; isActive: boolean; isCompact: boolean }) {
  const { t } = useTranslation()
  const active = useSelected(store, state => state.active?.state.path ?? null)
  const { graph, error, load } = useGraph(store, isActive)
  const [settings, change] = useSettings(store, graph?.root)
  const openFile = useOpenFile(store)
  const addToChat = useAddToChat(store)
  const showFiles = useShowFiles(isCompact)
  const [places] = React.useState(() => new Map<string, Point>())
  const [stand] = React.useState(newStand)
  const [isFailed, setIsFailed] = React.useState(false)
  const view = React.useRef<GraphView | null>(null)
  const [isSetting, setIsSetting] = React.useState(false)
  const [menu, setMenu] = React.useState<GraphNode | null>(null)
  /** A note to make, and the one with a link to it */
  const [missing, setMissing] = React.useState<{ name: string; from: string } | null>(null)

  const note = active && isMarkdown(active) ? active : null
  const center = scope.around ? note : null
  const { search, tags, attachments, existingOnly, orphans, depth, incoming, outgoing, neighborLinks, groups } = settings
  const folders = React.useMemo(() => graph ? foldersOf(graph) : [], [graph])
  const tagged = React.useMemo(() => graph ? tagsOf(graph) : new Map<string, string[]>(), [graph])
  const part = React.useMemo(() => {
    if (!graph) return null
    const kinds = ofKinds(graph, { tags, attachments, existingOnly })
    if (center) return around(kinds, center, { depth, incoming, outgoing, neighborLinks })
    const inside = found(kinds, graph.root, tagged, scope.folder, search)
    return orphans ? inside : withoutOrphans(inside)
  }, [graph, tagged, center, scope.folder, search, tags, attachments, existingOnly, orphans, depth, incoming, outgoing, neighborLinks])
  const colors = React.useMemo(() => part && graph ? colorsOf(part.nodes, groups, graph.root, tagged) : [], [part, graph, groups, tagged])

  const problem = error ?? (isFailed ? t('sonjjFiles.graphFailed') : null)

  const open = (node: GraphNode) => {
    if (node.kind === 'tag') {
      store.search(`#${node.path}`)
      showFiles()
    } else if (node.kind === 'missing') {
      const at = graph!.nodes.indexOf(graph!.nodes.find(({ kind, path }) => kind === 'missing' && path === node.path)!)
      const from = graph!.links.find(([, to]) => to === at)![0]
      // A name alone would be found next to that note once it is there
      if (/[\\/]/.test(node.path)) toast.error(t('sonjjFiles.linkNotFound', { name: node.path }))
      else setMissing({ name: /\.[a-z\d]{1,5}$/i.test(node.path) ? node.path : `${node.path}.md`, from: graph!.nodes[from]!.path })
    } else void openFile(node.path)
  }
  const openLocal = async (path: string) => {
    await openFile(path)
    store.showGraph({ folder: scope.folder, around: true })
  }

  return (
    <div role="tabpanel" className={cn('relative min-h-0 flex-1', !isActive && 'hidden')}>
      {part && part.nodes.length > 0 && !isFailed ? (
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div className="absolute inset-0">
              <GraphCanvas part={part} colors={colors} center={center} settings={settings} label={t('sonjjFiles.graph')} onOpen={open} onMenu={setMenu} places={places} view={view}
                subject={center ?? `${scope.folder ?? ''}?${search}`} stand={stand} onFailed={() => setIsFailed(true)} />
            </div>
          </ContextMenuTrigger>
          <StyledContextMenuContent>
            <StyledContextMenuItem onSelect={() => menu && open(menu)}>
              <FileText className="h-3.5 w-3.5" />{t('common.open')}
            </StyledContextMenuItem>
            {menu?.kind === 'note' && (
              <StyledContextMenuItem onSelect={() => void openLocal(menu.path)}>
                <Waypoints className="h-3.5 w-3.5" />{t('sonjjFiles.graphLocal')}
              </StyledContextMenuItem>
            )}
            {(menu?.kind === 'note' || menu?.kind === 'file') && (
              <>
                <StyledContextMenuItem onSelect={() => void addToChat({ path: menu.path, kind: 'file' })}>
                  <MessageSquarePlus className="h-3.5 w-3.5" />{t('sonjjFiles.addToChat')}
                </StyledContextMenuItem>
                <StyledContextMenuItem onSelect={() => void navigator.clipboard.writeText(menu.path)}>
                  <Copy className="h-3.5 w-3.5" />{t('common.copyPath')}
                </StyledContextMenuItem>
              </>
            )}
          </StyledContextMenuContent>
        </ContextMenu>
      ) : (
        <div className="flex flex-col items-start gap-3 px-4 pt-14 text-label text-secondary">
          {problem ?? (graph === undefined ? t('common.loading') : t(graph === null ? 'sonjjFiles.graphHome' : 'sonjjFiles.graphEmpty'))}
          {problem && <Button size="sm" variant="secondary" onClick={() => { setIsFailed(false); load() }}>{t('common.retry')}</Button>}
        </div>
      )}
      {graph && (
        <>
          <ScopePicker folders={folders} root={graph.root} scope={scope} note={note} onPick={picked => store.showGraph(picked)} />
          {isSetting ? <SettingsPanel settings={settings} isLocal={center !== null} onChange={change} onClose={() => setIsSetting(false)} /> : (
            <div className="absolute right-2 top-2 z-10 flex flex-col gap-1">
              <HeaderIconButton className="bg-floating shadow-elev-1" icon={<Settings className="h-4 w-4" />} tooltip={t('sonjjFiles.graphSettings')} onClick={() => setIsSetting(true)} />
              <HeaderIconButton className="bg-floating shadow-elev-1" icon={<WandSparkles className="h-4 w-4" />} tooltip={t('sonjjFiles.graphAnimate')} onClick={() => view.current?.animate()} />
            </div>
          )}
          {graph.partial && <p className="absolute inset-x-2 bottom-2 rounded-md bg-floating px-3 py-1.5 text-label-sm text-secondary shadow-elev-1">{t('sonjjFiles.partialSearch')}</p>}
        </>
      )}
      {missing && (
        <ConfirmDialog
          title={t('sonjjFiles.linkNotFound', { name: missing.name })}
          description={t('sonjjFiles.graphCreate', { name: nameOf(missing.from) })}
          action={t('sonjjFiles.newFile')}
          danger={false}
          onConfirm={() => store.create(folderOf(missing.from), missing.name, 'file').catch(err => toast.error(errorText(err)))}
          onClose={() => setMissing(null)}
        />
      )}
    </div>
  )
}

const showPicked = (row: HTMLElement | null) => row?.scrollIntoView({ block: 'nearest' })

/** Remembered per workspace. Until something is changed here they are those of Obsidian, when it is used for the same folder. */
function useSettings(store: FilesStore, root: string | undefined) {
  const { activeWorkspaceId } = useAppShellContext()
  // The store is of one workspace, and so is this tab
  const [workspaceId] = React.useState(activeWorkspaceId ?? '')
  const [settings, setSettings] = React.useState(() => savedSettings(workspaceId))
  React.useEffect(() => {
    if (!root || settings) return
    let stale = false
    void obsidianSettings(store.api, root).then(found => { if (!stale) setSettings(known => known ?? found) })
    return () => { stale = true }
  }, [store, root, settings])
  const current = settings ?? DEFAULTS
  const change = (part: Partial<GraphSettings>) => {
    const next = { ...current, ...part }
    setSettings(next)
    saveSettings(workspaceId, next)
  }
  return [current, change] as const
}

/** Read again when the graph comes up, and when files may have changed while it is shown. `graph` is undefined until it is there. */
function useGraph(store: FilesStore, isActive: boolean) {
  const { t } = useTranslation()
  const [graph, setGraph] = React.useState<NoteGraph | null>()
  const [error, setError] = React.useState<string | null>(null)
  const [asked, setAsked] = React.useState(0)
  const refreshes = useSelected(store, state => state.refreshes)
  React.useEffect(() => {
    if (!isActive) return
    let stale = false
    // What was just typed counts too
    store.saveAll().then(() => store.api('graph', {})).then(
      found => {
        if (stale) return
        // The same as before is not laid out again
        setGraph(known => known && found && isSameGraph(known, found) ? known : found)
        setError(null)
      },
      err => {
        if (stale) return
        setGraph(undefined)
        setError(String(err).includes('Unknown file operation') ? t('sonjjFiles.graphOldServer') : errorText(err))
      },
    )
    return () => { stale = true }
  }, [store, isActive, asked, refreshes, t])
  return { graph, error, load: () => setAsked(count => count + 1) }
}

interface PickerProps {
  folders: GraphFolder[]
  root: string
  scope: GraphScope
  /** The open note; null when there is none */
  note: string | null
  onPick: (scope: GraphScope) => void
}

function ScopePicker({ folders, root, scope, note, onPick }: PickerProps) {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(new Set())
  const wanted = plain(query.trim())
  const below = (path: string) => path.slice(root.length + 1)
  // Those with it in their own name first, then those below one
  const isNamed = ({ path }: GraphFolder) => plain(nameOf(path)).includes(wanted)
  const matching = wanted ? folders.filter(({ path }) => plain(below(path)).includes(wanted)) : []
  const found = [...matching.filter(isNamed), ...matching.filter(folder => !isNamed(folder))]
  const toggle = (path: string) => setExpanded(known => {
    const next = new Set(known)
    if (!next.delete(path)) next.add(path)
    return next
  })
  const isLocal = scope.around && note !== null
  const picked = isLocal ? undefined : scope.folder
  const title = isLocal ? t('sonjjFiles.graphOf', { name: titleOf({ kind: 'note', path: note }) }) : picked ? nameOf(picked) : t('sonjjFiles.graphAllFolders')
  const pick = (folder: string | null, around = false) => {
    setIsOpen(false)
    onPick({ folder, around })
  }
  const row = 'flex w-full min-w-0 items-baseline gap-2 rounded-md py-1 pr-2 text-left text-label outline-none hover:bg-fill-hover focus-visible:bg-fill-hover'
  return (
    <Popover open={isOpen} onOpenChange={open => {
      setIsOpen(open)
      setQuery('')
      // Folded but for the way to the one shown
      if (open) setExpanded(new Set(folders.filter(({ path }) => picked && path !== picked && isIn(picked, path)).map(({ path }) => path)))
    }}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" className="absolute left-2 top-2 z-10 max-w-56 bg-paper" title={picked ?? undefined}>
          <span className="truncate">{title}</span><ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="p-1">
        <input
          value={query}
          placeholder={t('sonjjFiles.graphFindFolder')}
          aria-label={t('sonjjFiles.graphFindFolder')}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && wanted && found[0]) pick(found[0].path) }}
          className="h-8 w-full rounded-md bg-transparent px-2 text-label outline-none placeholder:text-tertiary"
        />
        <div className="max-h-80 overflow-y-auto">
          {!wanted && note && (
            <button type="button" onClick={() => pick(scope.folder, true)} className={cn(row, 'pl-2', isLocal && 'bg-fill-selected')}>
              <span className="truncate">{t('sonjjFiles.graphOf', { name: titleOf({ kind: 'note', path: note }) })}</span>
            </button>
          )}
          {!wanted && <button type="button" onClick={() => pick(null)} className={cn(row, 'pl-2', picked === null && 'bg-fill-selected')}>{t('sonjjFiles.graphAllFolders')}</button>}
          {!wanted && unfolded(folders, expanded).map(({ path, depth, notes, hasFolders }) => (
            <div key={path} style={{ paddingLeft: depth * 14 }} className={cn('flex items-center rounded-md hover:bg-fill-hover', path === picked && 'bg-fill-selected')}>
              <button
                type="button"
                aria-label={nameOf(path)}
                aria-expanded={hasFolders ? expanded.has(path) : undefined}
                onClick={() => toggle(path)}
                className={cn('grid size-7 shrink-0 place-items-center rounded-md text-tertiary outline-none hover:text-foreground focus-visible:bg-fill-hover', !hasFolders && 'invisible')}
              >
                <ChevronRight className={cn('size-3.5 transition-transform duration-micro', expanded.has(path) && 'rotate-90')} />
              </button>
              <button ref={path === picked ? showPicked : undefined} type="button" title={path} onClick={() => pick(path)} className="flex h-7 min-w-0 flex-1 items-center gap-2 pr-2 text-left text-label outline-none focus-visible:underline">
                <span className="min-w-0 flex-1 truncate">{nameOf(path)}</span>
                <span className="text-label-sm text-tertiary">{notes}</span>
              </button>
            </div>
          ))}
          {found.slice(0, MAX_LISTED).map(({ path, notes }) => (
            <button key={path} type="button" title={path} onClick={() => pick(path)} className={cn(row, 'pl-2', path === picked && 'bg-fill-selected')}>
              <span className="max-w-[70%] shrink-0 truncate">{nameOf(path)}</span>
              <span className="min-w-0 flex-1 truncate text-label-sm text-tertiary">{below(folderOf(path))}</span>
              <span className="text-label-sm text-tertiary">{notes}</span>
            </button>
          ))}
          {/* The rest is found by typing */}
          {found.length > MAX_LISTED && <p className="px-2 py-1 text-label-sm text-tertiary">…</p>}
          {wanted && found.length === 0 && <p className="px-2 py-1 text-label-sm text-tertiary">{t('sonjjFiles.noMatches')}</p>}
        </div>
      </PopoverContent>
    </Popover>
  )
}
