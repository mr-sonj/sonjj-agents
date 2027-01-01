import { AlertCircle, Bot, Clock, Inbox, Radio } from 'lucide-react'
import type { TFunction } from 'i18next'
import type { LinkItem } from '@/components/app-shell/LeftSidebar'
import type { AutomationRuns, RunGrouping } from './groups'

/** The chats in the Automation tab: all runs, then one row per automation. */
export function runsNavItems({ t, rows, automations, nameOf, listed, onOpen, onMarkAllRead }: {
  t: TFunction
  rows: readonly AutomationRuns[]
  automations: readonly { id: string; event: string }[]
  nameOf: RunGrouping['nameOf']
  /** The runs that are listed: of one automation, or all of them. Null when something else is open. */
  listed: { automationId?: string } | null
  onOpen: (automationId?: string) => void
  onMarkAllRead: () => void
}): LinkItem[] {
  const eventOf = new Map(automations.map(({ id, event }) => [id, event]))
  return [
    {
      id: 'nav:runs',
      title: t('runs.all'),
      label: String(rows.reduce((count, { chatIds }) => count + chatIds.length, 0)),
      icon: Inbox,
      variant: listed && !listed.automationId ? 'default' : 'ghost',
      onClick: () => onOpen(),
      contextMenu: { type: 'runs', onMarkAllRead },
    },
    ...rows.map(({ automationId, chatIds, attention, unread }): LinkItem => ({
      id: `nav:runs:${automationId}`,
      title: nameOf(automationId) ?? t('runs.deletedAutomations'),
      label: String(chatIds.length),
      dot: unread ? t('runs.unread') : undefined,
      icon: attention > 0
        ? <AlertCircle className="size-4 text-destructive" role="img" aria-label={t('runs.failedNotification')} />
        : !eventOf.has(automationId) ? Bot : eventOf.get(automationId) === 'SchedulerTick' ? Clock : Radio,
      variant: listed?.automationId === automationId ? 'default' : 'ghost',
      onClick: () => onOpen(automationId),
      contextMenu: chatIds.length > 0 ? { type: 'runs', chatIds } : undefined,
    })),
  ]
}
