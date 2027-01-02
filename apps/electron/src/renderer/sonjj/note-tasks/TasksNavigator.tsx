/** The open tasks of the notes, in place of the chat list. */

import * as React from 'react'
import { useAtomValue } from 'jotai'
import { RefreshCw, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { NoteTaskList } from '@craft-agent/shared/sonjj/note-tasks/types'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { useAppShellContext } from '@/context/AppShellContext'
import { isSessionsNavigation, useNavigation, useNavigationState } from '@/contexts/NavigationContext'
import { filesApi } from '../files/api'
import { listTabAtom, shownTab } from '../files/list-tab'
import type { FilesStore } from '../files/store'
import { useFilesStore } from '../files/use-files'
import { AllLists, FolderList, FolderTabs } from './Lists'
import { useNoteTasks, useReadNoteTasks } from './store'
import { useChecklist } from './use-checklist'

/** Takes the place of everything after it in the list column while tasks are shown. */
export function TasksNavigator({ compensateForStoplight }: { compensateForStoplight: boolean }) {
  const picked = useAtomValue(listTabAtom)
  const store = useFilesStore()
  const { activeWorkspaceId } = useAppShellContext()
  const { settings } = useNoteTasks(activeWorkspaceId)
  const navState = useNavigationState()
  if (!isSessionsNavigation(navState) || !store || !activeWorkspaceId) return null
  if (shownTab(picked, !!settings?.enabled, navState.filter.kind === 'automationRuns') !== 'tasks') return null
  return (
    <div className="flex min-h-0 flex-1 flex-col [&~*]:hidden">
      <Tasks key={activeWorkspaceId} store={store} workspaceId={activeWorkspaceId} compensateForStoplight={compensateForStoplight} />
    </div>
  )
}

function Tasks({ store, workspaceId, compensateForStoplight }: { store: FilesStore; workspaceId: string; compensateForStoplight: boolean }) {
  const { t } = useTranslation()
  const read = useReadNoteTasks(workspaceId)
  // After this `useFollowNoteTasks` keeps them up to date
  React.useEffect(() => { void read() }, [read])

  const { list, error, today, all, folders, shown, show, count, attempt, actions, tickedActions } = useChecklist(store, workspaceId)
  const { navigateToSession } = useNavigation()
  const dismiss = (linkId: string) => void attempt(() => filesApi(workspaceId)('noteTasksDismiss', { linkId }))

  const listProps = { today, workspaceId, actions, tickedActions }
  return (
    <>
      <PanelHeader
        title={count > 0 ? t('sonjjNoteTasks.open', { count }) : t('sonjjNoteTasks.tasks')}
        compensateForStoplight={compensateForStoplight}
        actions={<HeaderIconButton icon={<RefreshCw className="h-3.5 w-3.5" />} tooltip={t('common.refresh')} onClick={() => void store.refresh()} />}
      />
      {list && folders && <FolderTabs folders={folders} shown={shown} onShow={show} />}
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
