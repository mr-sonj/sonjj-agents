/** The open tasks of the notes, in place of the chat list. */

import * as React from 'react'
import { useAtomValue } from 'jotai'
import { RefreshCw, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { BoxRef, NoteTaskList } from '@craft-agent/shared/sonjj/note-tasks/types'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { useAppShellContext } from '@/context/AppShellContext'
import { isSessionsNavigation, useNavigation, useNavigationState } from '@/contexts/NavigationContext'
import { filesApi } from '../files/api'
import { listTabAtom } from '../files/list-tab'
import { localNow } from '../files/local-now'
import { saveAllFiles, type FilesStore } from '../files/store'
import { errorText, useFilesStore, useOpenFile } from '../files/use-files'
import { arrange, byFolder, byTime, countToDo, folderNameOf, recentlyTicked } from './arrange'
import { CreateSession } from './CreateSession'
import { AllLists, FolderList, FolderTabs, useFolder } from './Lists'
import type { Job } from './message'
import { useNoteTasks, useReadNoteTasks } from './store'
import type { Actions, TickedActions } from './TaskList'

/** Takes the place of everything after it in the list column while tasks are shown. */
export function TasksNavigator({ compensateForStoplight }: { compensateForStoplight: boolean }) {
  const shown = useAtomValue(listTabAtom) === 'tasks'
  const store = useFilesStore()
  const { activeWorkspaceId } = useAppShellContext()
  const { settings } = useNoteTasks(activeWorkspaceId)
  const inSessions = isSessionsNavigation(useNavigationState())
  if (!shown || !inSessions || !store || !activeWorkspaceId || !settings?.enabled) return null
  return (
    <div className="flex min-h-0 flex-1 flex-col [&~*]:hidden">
      <Tasks key={activeWorkspaceId} store={store} workspaceId={activeWorkspaceId} compensateForStoplight={compensateForStoplight} />
    </div>
  )
}

function Tasks({ store, workspaceId, compensateForStoplight }: { store: FilesStore; workspaceId: string; compensateForStoplight: boolean }) {
  const { t } = useTranslation()
  const { settings, list, error } = useNoteTasks(workspaceId)
  const read = useReadNoteTasks(workspaceId)
  // After this `useFollowNoteTasks` keeps them up to date
  React.useEffect(() => { void read() }, [read])

  const openFile = useOpenFile(store)
  const { navigateToSession } = useNavigation()
  const [starting, setStarting] = React.useState<{ task: Job; path: string } | null>(null)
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
    start: (note, task) => setStarting({ task, path: note.path }),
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
  const dismiss = (linkId: string) => void attempt(() => filesApi(workspaceId)('noteTasksDismiss', { linkId }))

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
  const tickedActions: TickedActions = {
    untick: ({ box, line, version, title }) => untick({ box, line, version }, title),
    openNote: ({ path, line }) => void openFile(path, { line, column: 0, length: 0 }),
    openSession: navigateToSession,
  }
  const listProps = { today, workspaceId, actions, tickedActions }
  return (
    <>
      <PanelHeader
        title={count > 0 ? t('sonjjNoteTasks.open', { count }) : t('sonjjNoteTasks.tasks')}
        compensateForStoplight={compensateForStoplight}
        actions={<HeaderIconButton icon={<RefreshCw className="h-3.5 w-3.5" />} tooltip={t('common.refresh')} onClick={() => void store.refresh()} />}
      />
      {list && chosen && <FolderTabs folders={folders} shown={shown} onShow={show} />}
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-4">
        {error && <p className="px-2 py-1 text-label text-destructive">{error}</p>}
        {list && <NotTicked list={list} onOpen={navigateToSession} onDismiss={dismiss} />}
        {list && (shown ? <FolderList shown={shown} {...listProps} /> : <AllLists {...all} {...listProps} />)}
        {list && !shown && list.notes.length === 0 && <p className="px-2 py-1 text-label text-tertiary">{t('sonjjNoteTasks.empty')}</p>}
        {list && (
          <div className="flex flex-col gap-1 px-2 pt-2 text-label-sm text-tertiary">
            {list.more && <p>{t('sonjjNoteTasks.more')}</p>}
            {list.partial && <p>{t('sonjjNoteTasks.partial')}</p>}
            {list.missingFolders.length > 0 && <p>{t('sonjjNoteTasks.missingFolders', { folders: list.missingFolders.join(', ') })}</p>}
          </div>
        )}
      </div>
      {starting && <CreateSession workspaceId={workspaceId} task={starting.task} path={starting.path} onDone={() => void read()} onClose={() => setStarting(null)} />}
    </>
  )
}

/** Sessions that are done while the note is not: the user has to look at those. */
function NotTicked({ list, onOpen, onDismiss }: { list: NoteTaskList; onOpen: (sessionId: string) => void; onDismiss: (linkId: string) => void }) {
  const { t } = useTranslation()
  if (list.notTicked.length === 0) return null
  return (
    <div className="mb-2 rounded-md bg-fill-hover px-2 py-1.5 text-label-sm text-secondary">
      <p>{t('sonjjNoteTasks.notTicked')}</p>
      {list.notTicked.map(({ linkId, sessionId, texts }) => (
        <div key={linkId} className="flex items-center gap-1">
          <button type="button" className="min-w-0 flex-1 truncate py-0.5 text-left text-foreground hover:underline" onClick={() => onOpen(sessionId)}>{texts.join(', ')}</button>
          <button type="button" className="shrink-0 rounded-sm p-1 hover:bg-fill-hover" title={t('common.dismiss')} aria-label={t('common.dismiss')} onClick={() => onDismiss(linkId)}>
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  )
}
