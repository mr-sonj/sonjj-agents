/** The rows of the Tasks tab: sections, notes, headings, tasks and their steps. */

import * as React from 'react'
import { atom, useAtom, useAtomValue } from 'jotai'
import { ChevronRight, Eye, EyeOff, FileText, FileX, MessageSquare, MessageSquarePlus, Pin, PinOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { lastDay } from '@craft-agent/shared/sonjj/note-tasks/note-date'
import type { NoteTask, TaskNote, TickedTask } from '@craft-agent/shared/sonjj/note-tasks/types'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { StatusBadge } from '@/components/app-shell/kanban/StatusBadge'
import { ContextMenu, ContextMenuTrigger, StyledContextMenuContent, StyledContextMenuItem } from '@/components/ui/styled-context-menu'
import { useAppShellContext } from '@/context/AppShellContext'
import { cn } from '@/lib/utils'
import { groupsOf } from './arrange'
import { noteHeading } from './headings'
import { canChoose, choices, type Job, progressOf, type TaskGroup } from './message'

export interface Actions {
  tick: (note: TaskNote, task: NoteTask) => void
  untick: (note: TaskNote, task: NoteTask) => void
  start: (note: TaskNote, job: Job) => void
  openNote: (note: TaskNote, task?: NoteTask) => void
  openSession: (sessionId: string) => void
  hide: (tasks: NoteTask[], hidden: boolean) => void
  /** Never look in this note again */
  skip: (note: TaskNote) => void
  /** Whether its tasks are shown among those of these days. Null when that is not up to this note alone */
  follow: (note: TaskNote) => (() => void) | null
}

/** What the user has folded or unfolded, for as long as the app is open */
const toggledAtom = atom<ReadonlySet<string>>(new Set<string>())

function useFold(place: string, isOpenAtFirst: boolean) {
  const [toggled, setToggled] = useAtom(toggledAtom)
  const toggle = () => setToggled(known => {
    const next = new Set(known)
    if (!next.delete(place)) next.add(place)
    return next
  })
  return [isOpenAtFirst !== toggled.has(place), toggle] as const
}

const Chevron = ({ isOpen }: { isOpen: boolean }) =>
  <ChevronRight aria-hidden className={cn('size-3.5 shrink-0 text-tertiary transition-transform duration-micro', isOpen && 'rotate-90')} />

const row = 'flex h-7 min-w-0 flex-1 items-center gap-1 rounded-md px-1.5 text-left text-label-sm outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring'

/** Nothing when it is empty. */
export function Section({ title, count, place, children }: { title: string; count?: number; place: string; children: React.ReactNode[] }) {
  const [isOpen, toggle] = useFold(place, false)
  if (children.length === 0) return null
  return (
    <section className="mt-3 border-t border-subtle pt-2">
      <button type="button" aria-expanded={isOpen} onClick={toggle} className={cn(row, 'w-full hover:bg-fill-hover')}>
        <Chevron isOpen={isOpen} />
        <span className="min-w-0 flex-1 truncate font-medium text-tertiary">{title}</span>
        <span className="shrink-0 text-tertiary tabular-nums">{count}</span>
      </button>
      {isOpen && children}
    </section>
  )
}

export function Note({ note, today, isHidden, place, actions }: { note: TaskNote; today: string; isHidden: boolean; place: string; actions: Actions }) {
  const { t, i18n } = useTranslation()
  const isDated = !!lastDay(note.file)
  const key = `${place}:${isHidden}:${note.file}`
  const [isOpen, toggle] = useFold(key, isDated || isHidden || !!note.followed)
  const { title, detail } = noteHeading(note.file, today, i18n.language, t)
  // In a note of a day each box is something to do. In others they often are a list to go through together
  const groups = React.useMemo(() => isDated || isHidden ? [] : groupsOf(note), [note, isDated, isHidden])
  const follow = actions.follow(note)
  const tasks = (of: NoteTask[]) => of.map(task => <Task key={task.line} task={task} top={task} note={note} place={key} actions={actions} />)
  return (
    <div className="pt-1">
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div className="flex items-center rounded-md hover:bg-fill-hover data-[state=open]:bg-fill-hover">
            <button type="button" title={note.path} aria-expanded={isOpen} onClick={toggle} className={row}>
              <Chevron isOpen={isOpen} />
              <span className="min-w-0 truncate font-medium text-secondary">{title}</span>
              <span className="min-w-0 flex-1 truncate text-tertiary">{detail}</span>
              {!isOpen && <span className="shrink-0 text-tertiary tabular-nums">{note.tasks.length}</span>}
            </button>
            {groups.length === 1 && <StartButton note={note} group={groups[0]!} actions={actions} />}
          </div>
        </ContextMenuTrigger>
        <StyledContextMenuContent>
          <StyledContextMenuItem onSelect={() => actions.openNote(note)}><FileText className="h-3.5 w-3.5" />{t('sonjjNoteTasks.openNote')}</StyledContextMenuItem>
          {follow && (
            <StyledContextMenuItem onSelect={follow}>
              {note.followed ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}{t(note.followed ? 'sonjjNoteTasks.unfollowNote' : 'sonjjNoteTasks.followNote')}
            </StyledContextMenuItem>
          )}
          <StyledContextMenuItem onSelect={() => actions.skip(note)}><FileX className="h-3.5 w-3.5" />{t('sonjjNoteTasks.skipNote')}</StyledContextMenuItem>
        </StyledContextMenuContent>
      </ContextMenu>
      {isOpen && (groups.length > 1
        ? groups.map(group => <Group key={group.title} group={group} note={note} place={key} actions={actions}>{tasks(group.children)}</Group>)
        : tasks(note.tasks))}
    </div>
  )
}

function Group({ group, note, place, actions, children }: { group: TaskGroup; note: TaskNote; place: string; actions: Actions; children: React.ReactNode }) {
  const { t } = useTranslation()
  const [isOpen, toggle] = useFold(`${place}#${group.title}`, !!note.followed)
  return (
    <div className="pl-3">
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div className="flex items-center rounded-md hover:bg-fill-hover data-[state=open]:bg-fill-hover">
            <button type="button" title={group.title} aria-expanded={isOpen} onClick={toggle} className={row}>
              <Chevron isOpen={isOpen} />
              <span className="min-w-0 flex-1 truncate text-secondary">{group.title}</span>
              <span className="shrink-0 text-tertiary tabular-nums">{group.children.length}</span>
            </button>
            <StartButton note={note} group={group} actions={actions} />
          </div>
        </ContextMenuTrigger>
        <StyledContextMenuContent>
          <StyledContextMenuItem onSelect={() => actions.hide(group.children, true)}><EyeOff className="h-3.5 w-3.5" />{t('sonjjNoteTasks.hide')}</StyledContextMenuItem>
        </StyledContextMenuContent>
      </ContextMenu>
      {isOpen && children}
    </div>
  )
}

function StartButton({ note, group, actions }: { note: TaskNote; group: TaskGroup; actions: Actions }) {
  const { t } = useTranslation()
  if (choices(group).length === 0) return null
  return (
    <button
      type="button"
      title={t('sonjjNoteTasks.start')}
      aria-label={`${t('sonjjNoteTasks.start')}: ${group.title}`}
      onClick={() => actions.start(note, group)}
      className="mr-1 shrink-0 rounded-sm p-1 text-tertiary hover:text-foreground"
    >
      <MessageSquarePlus className="size-3.5" />
    </button>
  )
}

/** `top`: the task that this is a step of, or itself */
function Task({ task, top, note, place, parentSession, actions }: { task: NoteTask; top: NoteTask; note: TaskNote; place: string; parentSession?: string; actions: Actions }) {
  const { t } = useTranslation()
  const key = `${place}/${[...task.ref.parents, task.ref.text].join('/')}`
  // Done above and open below: something was forgotten
  const [isOpen, toggle] = useFold(key, task !== top || task.done)
  const progress = progressOf(task)
  const { sessionId } = task
  // A step is mostly done along with its task. For just the step there is the menu
  const open = () => sessionId ? actions.openSession(sessionId) : actions.start(note, canChoose(top) ? top : task)
  return (
    <div>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div className="flex min-w-0 items-start gap-2 rounded-md py-1 pl-2 pr-1.5 text-label hover:bg-fill-hover data-[state=open]:bg-fill-hover">
            <input
              type="checkbox"
              checked={task.done}
              aria-label={t(task.done ? 'sonjjNoteTasks.untick' : 'sonjjNoteTasks.tick', { name: task.title })}
              title={t(task.done ? 'sonjjNoteTasks.untick' : 'sonjjNoteTasks.tick', { name: task.title })}
              className="mt-[3px] size-3.5 shrink-0 accent-accent"
              onChange={() => (task.done ? actions.untick : actions.tick)(note, task)}
            />
            <button
              type="button"
              disabled={task.done && !sessionId}
              title={task.details || undefined}
              onClick={open}
              className={cn('min-w-0 flex-1 text-left outline-none [overflow-wrap:anywhere] focus-visible:underline', canChoose(task) ? 'text-foreground' : 'text-tertiary', task.done && 'line-through')}
            >
              {task.title}
            </button>
            {sessionId && sessionId !== parentSession && <SessionStatusOf sessionId={sessionId} />}
            {progress && (
              <button type="button" aria-expanded={isOpen} aria-label={t('sonjjNoteTasks.steps', { name: task.title })} onClick={toggle} className="flex shrink-0 items-center gap-0.5 rounded-sm text-label-sm text-tertiary tabular-nums hover:text-foreground">
                {progress.done}/{progress.all}<Chevron isOpen={isOpen} />
              </button>
            )}
          </div>
        </ContextMenuTrigger>
        <StyledContextMenuContent>
          {canChoose(task) && (
            <StyledContextMenuItem onSelect={() => actions.start(note, task)}><MessageSquarePlus className="h-3.5 w-3.5" />{t('sonjjNoteTasks.start')}</StyledContextMenuItem>
          )}
          {sessionId && (
            <StyledContextMenuItem onSelect={() => actions.openSession(sessionId)}><MessageSquare className="h-3.5 w-3.5" />{t('sonjjNoteTasks.openSession')}</StyledContextMenuItem>
          )}
          <StyledContextMenuItem onSelect={() => actions.openNote(note, task)}><FileText className="h-3.5 w-3.5" />{t('sonjjNoteTasks.openNote')}</StyledContextMenuItem>
          {task === top && (
            <StyledContextMenuItem onSelect={() => actions.hide([task], !task.hidden)}>
              {task.hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}{t(task.hidden ? 'sonjjNoteTasks.unhide' : 'sonjjNoteTasks.hide')}
            </StyledContextMenuItem>
          )}
        </StyledContextMenuContent>
      </ContextMenu>
      {isOpen && task.children.length > 0 && (
        <div className="ml-[14px] border-l border-subtle pl-1">
          {task.children.map(child => <Task key={child.line} task={child} top={top} note={note} place={place} parentSession={sessionId ?? parentSession} actions={actions} />)}
        </div>
      )}
    </div>
  )
}

export interface TickedActions {
  untick: (task: TickedTask) => void
  openNote: (task: TickedTask) => void
}

/** Ticked in its note, to open again. `today`: to say which note it is in, when nothing above does. */
export function Ticked({ task, today, actions }: { task: TickedTask; today?: string; actions: TickedActions }) {
  const { t, i18n } = useTranslation()
  const label = t('sonjjNoteTasks.untick', { name: task.title })
  return (
    <div className="flex min-w-0 items-start gap-2 rounded-md py-1 pl-2 pr-1.5 text-label hover:bg-fill-hover">
      <input type="checkbox" checked aria-label={label} title={label} className="mt-[3px] size-3.5 shrink-0 accent-accent" onChange={() => actions.untick(task)} />
      <button type="button" title={task.path} onClick={() => actions.openNote(task)} className="min-w-0 flex-1 text-left text-tertiary outline-none [overflow-wrap:anywhere] focus-visible:underline">
        <span className="line-through">{task.title}</span>
        {today && <span className="block truncate text-label-sm">{noteHeading(task.box.file, today, i18n.language, t).title}</span>}
      </button>
    </div>
  )
}

/** What is ticked in one note. */
export function TickedNote({ file, tasks, today, place, actions }: { file: string; tasks: TickedTask[]; today: string; place: string; actions: TickedActions }) {
  const { t, i18n } = useTranslation()
  const [isOpen, toggle] = useFold(`${place}:${file}`, false)
  const { title, detail } = noteHeading(file, today, i18n.language, t)
  return (
    <div className="pl-3">
      <button type="button" title={tasks[0]?.path} aria-expanded={isOpen} onClick={toggle} className={cn(row, 'w-full hover:bg-fill-hover')}>
        <Chevron isOpen={isOpen} />
        <span className="min-w-0 truncate text-secondary">{title}</span>
        <span className="min-w-0 flex-1 truncate text-tertiary">{detail}</span>
        <span className="shrink-0 text-tertiary tabular-nums">{tasks.length}</span>
      </button>
      {isOpen && tasks.map(task => <Ticked key={task.line} task={task} actions={actions} />)}
    </div>
  )
}

function SessionStatusOf({ sessionId }: { sessionId: string }) {
  const { sessionStatuses = [] } = useAppShellContext()
  const session = useAtomValue(sessionMetaMapAtom).get(sessionId)
  const status = sessionStatuses.find(({ id }) => id === session?.sessionStatus)
  return status ? <StatusBadge status={status} className="shrink-0" /> : <MessageSquare aria-hidden className="mt-0.5 size-3.5 shrink-0 text-tertiary" />
}
