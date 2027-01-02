/** The checklist in the sidebar: always in sight, unlike a tab. */

import * as React from 'react'
import { useAtom } from 'jotai'
import { Check, ChevronRight, ListTodo } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { NoteTask, TaskNote, TickedTask } from '@craft-agent/shared/sonjj/note-tasks/types'
import type { LinkItem, SidebarItem } from '@/components/app-shell/LeftSidebar'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/styled-context-menu'
import { useAppShellContext } from '@/context/AppShellContext'
import { cn } from '@/lib/utils'
import { listTabAtom } from '../files/list-tab'
import { localNow } from '../files/local-now'
import { arriveForTab } from '../files/show-files'
import type { FilesStore } from '../files/store'
import { useFilesStore } from '../files/use-files'
import { CreateSession } from './CreateSession'
import { FolderBar } from './FolderBar'
import { noteHeading } from './headings'
import { progressOf } from './message'
import { openTasks, useFollowNoteTasks, useNoteTasks, useReadNoteTasks } from './store'
import { type Actions, ChatOf, TaskMenu, type TickedActions, useFold } from './TaskList'
import { shortList } from './to-do'
import { startingAtom, useChecklist } from './use-checklist'

const ID = 'nav:checklist'
/** More would push the rest of the sidebar away; the list has them all */
const MOST = 7

interface Options {
  workspaceId: string | null
  /** A list of chats is what the list column is for now */
  inSessions: boolean
  /** Puts a list of chats there */
  showSessions: () => void
  isExpanded: (id: string) => boolean
  toggleExpanded: (id: string) => void
}

/** The row with the tasks below it, or null while the checklist is off. Also keeps them up to date. */
export function useChecklistRow({ workspaceId, inSessions, showSessions, isExpanded, toggleExpanded }: Options): LinkItem | null {
  const { t } = useTranslation()
  useFollowNoteTasks(workspaceId)
  const { settings, list } = useNoteTasks(workspaceId)
  const [tab, setTab] = useAtom(listTabAtom)
  // Drawn again with every change to any chat
  const today = localNow().slice(0, 10)
  const count = React.useMemo(() => openTasks(list, today), [list, today])
  const expanded = isExpanded(ID)

  return React.useMemo(() => {
    if (!workspaceId || !settings?.enabled) return null
    const open = () => {
      if (!inSessions) {
        arriveForTab()
        showSessions()
      }
      setTab('tasks')
    }
    return {
      id: ID,
      title: t('sonjjNoteTasks.tasks'),
      label: String(count),
      icon: ListTodo,
      variant: inSessions && tab === 'tasks' ? 'default' : 'ghost',
      onClick: open,
      expandable: true,
      expanded,
      onToggle: () => toggleExpanded(ID),
      content: <SidebarChecklist onOpenList={open} />,
    }
  }, [workspaceId, settings, count, tab, inSessions, showSessions, expanded, toggleExpanded, setTab, t])
}

function SidebarChecklist({ onOpenList }: { onOpenList: () => void }) {
  const store = useFilesStore()
  const { activeWorkspaceId } = useAppShellContext()
  if (!store || !activeWorkspaceId) return null
  return <ShortChecklist key={activeWorkspaceId} store={store} workspaceId={activeWorkspaceId} onOpenList={onOpenList} />
}

/** What the sidebar would take for moving between its rows, or for a click on the one it has the focus on */
const OWN_KEYS = new Set(['Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'])

/** Two lines for the eye, those of every other row: check boxes below the icons, text below the titles */
const line = 'flex w-full min-w-0 items-start gap-2 rounded-sm px-2 py-1 text-left text-label outline-none hover:bg-fill-hover'

function CheckBox({ checked, label, onToggle }: { checked: boolean; label: string; onToggle: () => void }) {
  return (
    <span className="group/box relative grid h-5 w-4 shrink-0 place-items-center">
      <input
        type="checkbox"
        checked={checked}
        aria-label={label}
        title={label}
        onChange={onToggle}
        className={cn(
          'size-3.5 appearance-none rounded-[4px] border outline-none transition-colors duration-micro focus-visible:ring-2 focus-visible:ring-ring',
          checked ? 'border-transparent bg-foreground/25' : 'border-foreground/25 hover:border-foreground/50',
        )}
      />
      <Check aria-hidden strokeWidth={3} className={cn('pointer-events-none absolute size-2.5', checked ? 'text-background' : 'text-tertiary opacity-0 group-hover/box:opacity-100')} />
    </span>
  )
}

function ShortTask({ note, task, actions }: { note: TaskNote; task: NoteTask; actions: Actions }) {
  const { t } = useTranslation()
  const { sessionId, lastChat } = task
  const progress = note.big ? { done: note.tasks.filter(step => step.done).length, all: note.tasks.length } : progressOf(task)
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className={cn(line, 'data-[state=open]:bg-fill-hover')}>
          <CheckBox checked={task.done} label={t('sonjjNoteTasks.tick', { name: task.title })} onToggle={() => actions.tick(note, task)} />
          <div className="min-w-0 flex-1">
            <button
              type="button"
              title={task.details ? `${task.title}\n\n${task.details}` : task.title}
              onClick={() => sessionId ? actions.openSession(sessionId) : actions.start(note, task)}
              className={cn('line-clamp-2 w-full text-left leading-5 outline-none [overflow-wrap:anywhere] focus-visible:underline', sessionId ? 'text-tertiary' : 'text-secondary hover:text-foreground')}
            >
              {task.title}
            </button>
            {note.big && <p title={note.big.title} className="truncate text-label-sm text-tertiary">{note.big.title}</p>}
            {(sessionId || lastChat) && <div className="flex pt-0.5"><ChatOf sessionId={sessionId} lastChat={lastChat} onOpen={actions.openSession} /></div>}
          </div>
          {progress && <span className="shrink-0 text-label-sm leading-5 text-tertiary tabular-nums">{progress.done}/{progress.all}</span>}
        </div>
      </ContextMenuTrigger>
      <TaskMenu task={task} isTop note={note} actions={actions} />
    </ContextMenu>
  )
}

function ShortTicked({ task, today, actions }: { task: TickedTask; today: string; actions: TickedActions }) {
  const { t, i18n } = useTranslation()
  const from = task.big?.title ?? noteHeading(task.box.file, today, i18n.language, t).title
  return (
    <div className={line}>
      <CheckBox checked label={t('sonjjNoteTasks.untick', { name: task.title })} onToggle={() => actions.untick(task)} />
      <button type="button" title={`${task.title}\n${from}`} onClick={() => actions.openNote(task)} className="min-w-0 flex-1 truncate text-left leading-5 text-tertiary line-through outline-none focus-visible:underline">
        {task.title}
      </button>
    </div>
  )
}

function ShortChecklist({ store, workspaceId, onOpenList }: { store: FilesStore; workspaceId: string; onOpenList: () => void }) {
  const { t } = useTranslation()
  const { list, today, all, folders, shown, show, actions, tickedActions } = useChecklist(store, workspaceId)
  const [showsDone, toggleDone] = useFold(`${workspaceId}:sidebar:ticked`, false)
  if (!list) return null
  const { rows, more } = shortList((shown ?? all.seen).recent, MOST)
  const ticked = shown?.ticked ?? all.ticked
  const moreButton = (count: number) => count > 0 && (
    <button type="button" onClick={onOpenList} className={cn(line, 'pl-8 text-label-sm text-tertiary hover:text-foreground')}>
      {t('chat.prWatch.checks.more', { count })}
    </button>
  )
  return (
    // No wider than the sidebar, however long a title is
    <div className="flex w-0 min-w-full flex-col gap-px" onKeyDown={event => { if (OWN_KEYS.has(event.key)) event.stopPropagation() }}>
      {folders && <FolderBar folders={folders} shown={shown} onShow={show} />}
      {rows.map(({ note, task }) => <ShortTask key={`${note.file}:${task.line}`} note={note} task={task} actions={actions} />)}
      {rows.length === 0 && (
        <p className="py-1 pl-8 pr-2 text-label-sm text-tertiary">
          {t(shown ? 'sonjjNoteTasks.nothingHere' : all.seen.others.length > 0 ? 'sonjjNoteTasks.chooseHint' : 'sonjjNoteTasks.empty')}
        </p>
      )}
      {moreButton(more)}
      {ticked.length > 0 && (
        <button type="button" aria-expanded={showsDone} onClick={toggleDone} className={cn(line, 'items-center text-tertiary hover:text-foreground')}>
          <span className="grid size-4 shrink-0 place-items-center"><ChevronRight aria-hidden className={cn('size-3.5 transition-transform duration-micro', showsDone && 'rotate-90')} /></span>
          <span className="min-w-0 flex-1 truncate">{t('sonjjNoteTasks.ticked')}</span>
          <span className="shrink-0 text-label-sm tabular-nums">{ticked.length}</span>
        </button>
      )}
      {showsDone && ticked.slice(0, MOST).map(task => <ShortTicked key={`${task.box.file}:${task.line}`} task={task} today={today} actions={tickedActions} />)}
      {showsDone && moreButton(ticked.length - MOST)}
    </div>
  )
}

const isLink = (item: SidebarItem): item is LinkItem => !('type' in item)

/** The sidebar with the checklist at its end, below a line. While that is open, no list of chats is, whatever the route says. */
export function withChecklist(links: SidebarItem[], row: LinkItem | null): SidebarItem[] {
  if (!row) return links
  const end: SidebarItem[] = [{ id: 'separator:checklist', type: 'separator' }, row]
  if (row.variant !== 'default') return [...links, ...end]
  const quiet = (link: LinkItem): LinkItem => ({
    ...link,
    variant: 'ghost',
    items: link.items?.map(item => isLink(item) ? quiet(item) : item),
    sortable: link.sortable && { ...link.sortable, leadingItems: link.sortable.leadingItems?.map(quiet) },
  })
  return [...links.map(item => isLink(item) ? quiet(item) : item), ...end]
}

/** What a click on a task opens, over whatever is on screen. */
export function ChecklistDialog({ workspaceId }: { workspaceId: string | null }) {
  const [starting, setStarting] = useAtom(startingAtom)
  const read = useReadNoteTasks(workspaceId)
  if (!starting || starting.workspaceId !== workspaceId) return null
  return <CreateSession workspaceId={workspaceId} task={starting.task} path={starting.path} onDone={() => void read()} onClose={() => setStarting(null)} />
}
