/** Chats and Files, the two tabs on top of the list column. What is below belongs to the tab. */

import { atom, useAtom } from 'jotai'
import { FolderTree, MessagesSquare } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { isSessionsNavigation, useNavigationState } from '@/contexts/NavigationContext'
import { hasFileExplorer } from './api'

export const filesShownAtom = atom(false)

export function FilesTabs() {
  const { t } = useTranslation()
  const [shown, setShown] = useAtom(filesShownAtom)
  const inSessions = isSessionsNavigation(useNavigationState())
  if (!inSessions || !hasFileExplorer()) return null

  return (
    <Tabs value={shown ? 'files' : 'chats'} onValueChange={value => setShown(value === 'files')} className="shrink-0 px-2.5 pt-2.5">
      <TabsList className="titlebar-no-drag flex w-full">
        <TabsTrigger value="chats" className="min-w-0 flex-1"><MessagesSquare />{t('sonjjFiles.chats')}</TabsTrigger>
        <TabsTrigger value="files" className="min-w-0 flex-1"><FolderTree />{t('sonjjFiles.files')}</TabsTrigger>
      </TabsList>
    </Tabs>
  )
}
