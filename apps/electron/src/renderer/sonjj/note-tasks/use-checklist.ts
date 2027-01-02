/** The checklist and what can be done with it, the same in the sidebar and in the list. */

import * as React from 'react'
import { atom, useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { BoxRef } from '@craft-agent/shared/sonjj/note-tasks/types'
import { useNavigation } from '@/contexts/NavigationContext'
import { localNow } from '../files/local-now'
import { saveAllFiles, type FilesStore } from '../files/store'
import { errorText, useOpenFile } from '../files/use-files'
import { arrange, byFolder, byTime, countToDo, folderNameOf, recentlyTicked } from './arrange'
import { useFolder } from './Lists'
import type { Job } from './message'
import { useNoteTasks } from './store'
import type { Actions, TickedActions } from './TaskList'

/** The task a session is about to be made for */
export const startingAtom = atom<{ workspaceId: string; task: Job; path: string } | null>(null)

export function useChecklist(store: FilesStore, workspaceId: string) {
  const { t } = useTranslation()
  const { settings, list, error } = useNoteTasks(workspaceId)
  const openFile = useOpenFile(store)
  const { navigateToSession } = useNavigation()
  const setStarting = useSetAtom(startingAtom)
  const attempt = async (action: () => Promise<unknown>) => {
    try {
      await action()
    } catch (err) {
      toast.error(errorText(err))
    }
    // The note may be open in a tab. This reads the tasks again too
    void store.refresh()
  }
  const untick = (box: { box: BoxRef; line: number; version?: string }, title: string) => void attempt(async () => {
    await saveAllFiles()
    if (!await store.api('noteTasksUntick', box)) toast.warning(t('sonjjNoteTasks.gone'), { description: title })
  })
  const actions: Actions = {
    tick: (note, task) => void attempt(async () => {
      // What is typed into the note but not saved yet would be in conflict with the tick
      await saveAllFiles()
      if (!await store.api('noteTasksTick', { box: task.ref, line: task.line, version: note.version })) {
        toast.warning(t('sonjjNoteTasks.gone'), { description: task.title })
        return
      }
      // It leaves the list at once, and the box is clicked by mistake easily
      const undo = () => untick({ box: task.ref, line: task.line }, task.title)
      toast.success(t('sonjjNoteTasks.isTicked', { name: task.title }), { action: { label: t('sonjjFiles.undo'), onClick: undo } })
    }),
    untick: (note, task) => untick({ box: task.ref, line: task.line, version: note.version }, task.title),
    start: (note, task) => setStarting({ workspaceId, task, path: note.path }),
    openNote: (note, task) => void openFile(note.path, task && { line: task.line, column: 0, length: 0 }),
    hide: (tasks, hidden) => void attempt(() => store.api('noteTasksHide', { boxes: tasks.map(task => task.ref), hidden })),
    skip: note => void attempt(async () => {
      if (!settings) return
      const skip = [...settings.skip, note.file.slice(1)]
      await store.api('noteTasksSaveSettings', { ...settings, skip })
      const undo = () => void attempt(() => store.api('noteTasksSaveSettings', settings))
      toast.success(t('sonjjNoteTasks.skipped', { name: note.file.slice(1) }), { action: { label: t('sonjjFiles.undo'), onClick: undo } })
    }),
    openSession: navigateToSession,
    unlink: (sessionId, task) => void attempt(() => store.api('noteTasksUnlink', { sessionId, box: task.ref })),
  }
  const tickedActions: TickedActions = {
    untick: ({ box, line, version, title }) => untick({ box, line, version }, title),
    openNote: ({ path, line }) => void openFile(path, { line, column: 0, length: 0 }),
    openSession: navigateToSession,
  }

  const today = localNow().slice(0, 10)
  const seen = React.useMemo(() => arrange(list?.notes ?? [], today), [list, today])
  const ticked = React.useMemo(() => recentlyTicked(list?.ticked ?? [], today), [list, today])
  // A single folder needs no name
  const chosen = settings && !settings.everywhere && settings.folders.length > 1 ? settings.folders : null
  const folders = React.useMemo(() => chosen ? byFolder({ ...seen, ticked }, chosen) : [], [seen, ticked, chosen])
  const all = React.useMemo(() => {
    if (!chosen) return { seen, ticked }
    const { ticked: inOrder, ...notes } = byTime({ ...seen, ticked })
    return { seen: { ...seen, ...notes }, ticked: inOrder, nameOf: folderNameOf(chosen) }
  }, [seen, ticked, chosen])
  const [shown, show] = useFolder(workspaceId, folders)
  const count = countToDo((shown ?? seen).recent)
  return { list, error, today, all, folders: chosen && folders, shown, show, count, attempt, actions, tickedActions }
}
