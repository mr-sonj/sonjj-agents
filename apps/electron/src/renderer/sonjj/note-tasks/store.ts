/** The tasks in the notes of a workspace, as its server last gave them. */

import * as React from 'react'
import { atom, useAtomValue, useSetAtom } from 'jotai'
import type { NoteTask, NoteTaskList, NoteTasksSettings } from '@craft-agent/shared/sonjj/note-tasks/types'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { WORKSPACE_SETTINGS_CHANGED_EVENT } from '@/context/AppShellContext'
import { filesApi, hasFileExplorer } from '../files/api'
import { filesStore } from '../files/store'
import { afterError } from './after-error'
import { arrange, countToDo } from './arrange'

export interface NoteTasks {
  /** Null on a server that knows nothing of them, or without a working directory */
  settings: NoteTasksSettings | null
  list: NoteTaskList | null
  error: string | null
}

const NOTHING: NoteTasks = { settings: null, list: null, error: null }
const byWorkspaceAtom = atom<Record<string, NoteTasks>>({})
/** The latest request of each workspace: an answer to an earlier one is out of date */
const requests = new Map<string, number>()

export function useNoteTasks(workspaceId: string | null): NoteTasks {
  return useAtomValue(byWorkspaceAtom)[workspaceId ?? ''] ?? NOTHING
}

export function useReadNoteTasks(workspaceId: string | null): () => Promise<void> {
  const set = useSetAtom(byWorkspaceAtom)
  return React.useCallback(async () => {
    if (!workspaceId || !hasFileExplorer()) return
    const request = (requests.get(workspaceId) ?? 0) + 1
    requests.set(workspaceId, request)
    const update = (change: (known: NoteTasks) => NoteTasks) => {
      if (requests.get(workspaceId) !== request) return
      set(all => ({ ...all, [workspaceId]: change(all[workspaceId] ?? NOTHING) }))
    }
    const api = filesApi(workspaceId)
    try {
      const settings = await api('noteTasksSettings', {})
      update(known => ({ ...known, settings }))
      const list = settings.enabled ? await api('noteTasksList', {}) : null
      update(known => ({ ...known, list, error: null }))
    } catch (error) {
      update(known => afterError(known, error))
    }
  }, [workspaceId, set])
}

const sessionsIn = (tasks: NoteTask[]): string[] => tasks.flatMap(task => [...(task.sessionId ? [task.sessionId] : []), ...sessionsIn(task.children)])

/** The server says that a session is done just before it starts to tick the note. The list then waits for that */
const TICK_MS = 300

const never = () => () => {}

/** Changes whenever the notes may have: Files looked at the disk again, or saved a file. */
function useNoteChanges(workspaceId: string | null): string {
  const store = workspaceId && hasFileExplorer() ? filesStore(workspaceId) : null
  return React.useSyncExternalStore(store?.subscribe ?? never, () => store ? `${store.state.refreshes}/${store.state.saves}` : '')
}

/** Files often looks again more than once in a row */
const SETTLE_MS = 50

/** For what is always on screen: reads them at first, whenever the notes may have changed, and once a chat of theirs has a new status. */
export function useFollowNoteTasks(workspaceId: string | null) {
  const read = useReadNoteTasks(workspaceId)
  const changes = useNoteChanges(workspaceId)
  React.useEffect(() => {
    const timer = setTimeout(() => void read(), SETTLE_MS)
    return () => clearTimeout(timer)
  }, [read, changes])
  React.useEffect(() => {
    // Another working directory has other notes
    const again = () => void read()
    window.addEventListener(WORKSPACE_SETTINGS_CHANGED_EVENT, again)
    return () => window.removeEventListener(WORKSPACE_SETTINGS_CHANGED_EVENT, again)
  }, [read])

  const { list } = useNoteTasks(workspaceId)
  const sessions = useAtomValue(sessionMetaMapAtom)
  const last = React.useRef(new Map<string, string>())
  React.useEffect(() => {
    const statuses = new Map(list?.notes.flatMap(note => sessionsIn(note.tasks)).map(id => {
      const session = sessions.get(id)
      return [id, session ? `${session.sessionStatus}/${session.kanbanColumn}` : 'gone']
    }))
    const isChanged = [...statuses].some(([id, status]) => (last.current.get(id) ?? status) !== status)
    last.current = statuses
    if (!isChanged || !workspaceId) return
    // Not stopped by the next change: it may be about something else
    // The note may be open in a tab. This reads the tasks again too
    setTimeout(() => void filesStore(workspaceId).refresh(), TICK_MS)
  }, [list, sessions, workspaceId])
}

/** What there is to do these days; the check boxes of other notes would drown it. */
export const openTasks = (list: NoteTaskList | null, today: string) => list ? countToDo(arrange(list.notes, today).recent) : 0
