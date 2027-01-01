import { AlertCircle, Inbox, Trash2 } from 'lucide-react'
import type { TFunction } from 'i18next'
import type { LinkItem, SidebarItem } from '@/components/app-shell/LeftSidebar'
import { getEventDisplayName, type AutomationListItem } from '@/components/automations/types'
import { workspaceAvatarBackground } from '@/components/ui/workspace-avatar-color'
import { cn } from '@/lib/utils'
import { formatShortAge } from '@/utils/session'
import type { AutomationRuns, RunGrouping } from './groups'

type Automation = Pick<AutomationListItem, 'id' | 'name' | 'event' | 'enabled' | 'issues' | 'lastExecutedAt'>

/** The initial of an automation on a color of its own. Steps of the golden angle keep neighbours far apart in hue. */
function AutomationTile({ automation, index, quiet }: { automation: Automation; index: number; quiet: boolean }) {
  return (
    <span
      aria-hidden
      title={getEventDisplayName(automation.event)}
      className={cn('grid size-4 place-items-center rounded-xs text-[10px] leading-none font-medium text-white', quiet && 'opacity-45')}
      style={{ backgroundColor: workspaceAvatarBackground(Math.round(index * 137.5 + 210) % 360) }}
    >
      {/* The file is written by hand: a name can be a number */}
      {[...String(automation.name).trim()][0]?.toUpperCase() ?? '?'}
    </span>
  )
}

/** The chats in the Automation tab: all runs, then one row per automation with when it last ran. */
export function runsNavItems({ t, rows, automations, nameOf, listed, onOpen, onMarkAllRead }: {
  t: TFunction
  rows: readonly AutomationRuns[]
  automations: readonly Automation[]
  nameOf: RunGrouping['nameOf']
  /** The runs that are listed: of one automation, or all of them. Null when something else is open. */
  listed: { automationId?: string } | null
  onOpen: (automationId?: string) => void
  onMarkAllRead: () => void
}): SidebarItem[] {
  const indexOf = new Map(automations.map(({ id }, index) => [id, index]))
  return [
    { id: 'section:runs', type: 'section', title: t('runs.title') },
    {
      id: 'nav:runs',
      title: t('runs.all'),
      label: String(rows.reduce((count, { chatIds }) => count + chatIds.length, 0)),
      icon: Inbox,
      variant: listed && !listed.automationId ? 'default' : 'ghost',
      onClick: () => onOpen(),
      contextMenu: { type: 'runs', onMarkAllRead },
    },
    ...rows.map(({ automationId, chatIds, attention, unread, lastRun }): LinkItem => {
      const index = indexOf.get(automationId) ?? -1
      const automation: Automation | undefined = automations[index]
      const stopped = automation?.issues ? t('automations.notRunning') : automation?.enabled === false ? t('automations.pausedTitle') : undefined
      // Its history also knows the runs whose chats are archived or deleted
      const ranAt = Math.max(lastRun ?? 0, automation?.lastExecutedAt ?? 0)
      return {
        id: `nav:runs:${automationId}`,
        title: nameOf(automationId) ?? t('runs.deletedAutomations'),
        label: automation ? stopped ?? (ranAt ? formatShortAge(ranAt) : undefined) : String(chatIds.length),
        dot: unread ? t('runs.unread') : undefined,
        icon: attention > 0
          ? <AlertCircle className="size-4 text-destructive" role="img" aria-label={t('runs.failedNotification')} />
          : automation ? <AutomationTile automation={automation} index={index} quiet={!!stopped || !ranAt} /> : Trash2,
        variant: listed?.automationId === automationId ? 'default' : 'ghost',
        onClick: () => onOpen(automationId),
        contextMenu: chatIds.length > 0 ? { type: 'runs', chatIds } : undefined,
      }
    }),
  ]
}
