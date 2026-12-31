/** The notes and the links between them, as in Obsidian: of every folder, of one, or around the note that is open. */

import * as React from 'react'
import { Copy, FileText, MessageSquarePlus, Settings, WandSparkles, Waypoints } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { GraphNode, NoteGraph } from '@craft-agent/shared/sonjj/files/types'
import { Button } from '@/components/ui/button'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { ContextMenu, ContextMenuTrigger, StyledContextMenuContent, StyledContextMenuItem } from '@/components/ui/styled-context-menu'
import { useAppShellContext } from '@/context/AppShellContext'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from '../ConfirmDialog'
import { folderOf, isMarkdown, nameOf } from '../paths'
import { useShowFiles } from '../show-files'
import type { FilesStore, GraphScope } from '../store'
import { useAddToChat } from '../use-add-to-chat'
import { errorText, useOpenFile, useSelected } from '../use-files'
import { GraphCanvas, type GraphView } from './GraphCanvas'
import type { Point } from './layout'
import { around, colorsOf, found, ofKinds, isSameGraph, searchOf, tagsOf, withoutOrphans } from './parts'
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
  // A folder takes the place of the search, and is seen there: a second filter beside it could hide all its notes
  const search = scope.folder && graph ? searchOf(graph.root, scope.folder) : settings.search
  const { tags, attachments, existingOnly, orphans, depth, incoming, outgoing, neighborLinks, groups } = settings
  const tagged = React.useMemo(() => graph ? tagsOf(graph) : new Map<string, string[]>(), [graph])
  const part = React.useMemo(() => {
    if (!graph) return null
    const kinds = ofKinds(graph, { tags, attachments, existingOnly })
    if (center) return around(kinds, center, { depth, incoming, outgoing, neighborLinks })
    const inside = found(kinds, graph.root, tagged, scope.folder, scope.folder ? '' : search)
    return orphans ? inside : withoutOrphans(inside)
  }, [graph, tagged, center, scope.folder, search, tags, attachments, existingOnly, orphans, depth, incoming, outgoing, neighborLinks])
  const colors = React.useMemo(() => part && graph ? colorsOf(part.nodes, groups, graph.root, tagged) : [], [part, graph, groups, tagged])

  const problem = error ?? (isFailed ? t('sonjjFiles.graphFailed') : null)

  const changeShown = (part: Partial<GraphSettings>) => {
    // From here on it is a search like any other
    if (scope.folder && part.search !== undefined) store.showGraph({ ...scope, folder: null })
    change(part)
  }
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
                subject={center ?? `?${search}`} stand={stand} onFailed={() => setIsFailed(true)} />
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
        <div className="flex flex-col items-start gap-3 p-4 pr-12 text-label text-secondary">
          {problem ?? (graph === undefined ? t('common.loading') : t(graph === null ? 'sonjjFiles.graphHome' : 'sonjjFiles.graphEmpty'))}
          {problem && <Button size="sm" variant="secondary" onClick={() => { setIsFailed(false); load() }}>{t('common.retry')}</Button>}
        </div>
      )}
      {graph && (
        <>
          {isSetting ? <SettingsPanel settings={{ ...settings, search }} isLocal={center !== null} onChange={changeShown} onClose={() => setIsSetting(false)} /> : (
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
