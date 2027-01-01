import { History } from 'lucide-react'
import type { TFunction } from 'i18next'
import type { RunPlaces } from '@craft-agent/shared/sonjj/automation-runs'
import type { SessionMeta } from '@/atoms/sessions'
import type { LinkItem } from '@/components/app-shell/LeftSidebar'

export function runsNavCounts(chats: readonly SessionMeta[], places: RunPlaces): { attention: number; unread: boolean } {
  const runs = chats.filter(chat => !chat.isArchived && places.runs.has(chat.id))
  return {
    attention: runs.filter(chat => places.attention.has(chat.id)).length,
    unread: runs.some(chat => chat.hasUnread === true),
  }
}

/** The "Runs" row under Automations. */
export function runsNavItem({ t, chats, places, active, onOpen, onMarkAllRead }: {
  t: TFunction
  chats: readonly SessionMeta[]
  places: RunPlaces
  active: boolean
  onOpen: () => void
  onMarkAllRead: () => void
}): LinkItem {
  const { attention, unread } = runsNavCounts(chats, places)
  return {
    id: 'nav:automations:runs',
    title: t('sidebar.runs'),
    label: String(attention),
    dot: unread ? t('runs.unread') : undefined,
    icon: History,
    variant: active ? 'default' : 'ghost',
    onClick: onOpen,
    contextMenu: { type: 'runs', onMarkAllRead },
  }
}
