/** Chats and Files, the tabs on top of the list column, and the checklist while the sidebar that has it is not there. What is below belongs to the tab. */

import * as React from 'react'
import { useAtom } from 'jotai'
import { FolderTree, ListTodo, MessagesSquare } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAppShellContext } from '@/context/AppShellContext'
import { isSessionsNavigation, useNavigationState } from '@/contexts/NavigationContext'
import { useChangedCount } from '../git'
import { openTasks, useNoteTasks } from '../note-tasks/store'
import { hasFileExplorer } from './api'
import { listTabAtom, shownTab, type ListTab } from './list-tab'
import { localNow } from './local-now'
import type { FilesStore } from './store'
import { useFilesStore } from './use-files'

/** Underlined, lighter than the tabs of the sidebar: these are inside what was picked there */
const TAB = '-mb-px h-full min-w-0 rounded-none border-b-2 border-transparent px-1.5 data-[state=active]:border-accent-solid data-[state=active]:bg-transparent data-[state=active]:shadow-none'

/** How many files git would commit */
function ChangedCount({ store }: { store: FilesStore }) {
  const { t } = useTranslation()
  const count = useChangedCount(store)
  if (count === 0) return null
  return <span title={t('sonjjGit.changes', { count })} className="text-tertiary tabular-nums">{count > 99 ? '99+' : count}</span>
}

export function FilesTabs({ hasSidebar }: { hasSidebar: boolean }) {
  const { t } = useTranslation()
  const [tab, setTab] = useAtom(listTabAtom)
  const { activeWorkspaceId } = useAppShellContext()
  const store = useFilesStore()
  const { settings, list } = useNoteTasks(activeWorkspaceId)
  const hasTasks = !!settings?.enabled
  // Drawn again with every change to any chat
  const today = localNow().slice(0, 10)
  const count = React.useMemo(() => openTasks(list, today), [list, today])
  const navState = useNavigationState()
  if (!isSessionsNavigation(navState) || !hasFileExplorer()) return null

  const inRuns = navState.filter.kind === 'automationRuns'
  const shown = shownTab(tab, hasTasks, inRuns)
  // Picked in the sidebar, it is a list of its own like Projects: no tab here is the open one
  if (shown === 'tasks' && hasSidebar) return null
  return (
    <Tabs value={shown} onValueChange={value => setTab(value as ListTab)} className="shrink-0 px-2.5 pt-2">
      <TabsList className="titlebar-no-drag flex h-8 w-full justify-start gap-2 rounded-none border-b border-separator bg-transparent p-0">
        <TabsTrigger value="chats" className={TAB}><MessagesSquare />{t(inRuns ? 'runs.title' : 'sonjjFiles.chats')}</TabsTrigger>
        <TabsTrigger value="files" className={TAB}><FolderTree />{t('sonjjFiles.files')}{store && <ChangedCount store={store} />}</TabsTrigger>
        {hasTasks && !hasSidebar && !inRuns && (
          <TabsTrigger value="tasks" className={TAB}>
            <ListTodo />{t('sonjjNoteTasks.tasks')}{count > 0 && <span className="text-tertiary tabular-nums">{count}</span>}
          </TabsTrigger>
        )}
      </TabsList>
    </Tabs>
  )
}
