import { useMemo } from 'react'
import { useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import { Spinner } from '@craft-agent/ui'
import type { SessionMeta } from '@/atoms/sessions'
import type { LinkItem } from '@/components/app-shell/LeftSidebar'
import type { SessionStatus } from '@/config/session-status-config'
import { awaitingPermissionAtom, runPlacesAtom } from '../automation-runs'
import { projectActivity } from './activity'
import { ProjectTile } from './ProjectTile'

type Look = Pick<LinkItem, 'icon' | 'iconColorable' | 'label' | 'dot' | 'mark'>

/** How the row of a project looks: its tile, its open chats, and whether it waits for the user or an agent works there. */
export function useProjectLook(chats: readonly SessionMeta[], statuses: readonly SessionStatus[]): (project: { id: string; name: string }) => Look {
  const { t } = useTranslation()
  const awaitsPermission = useAtomValue(awaitingPermissionAtom)
  const places = useAtomValue(runPlacesAtom)
  const activity = useMemo(() => {
    const closed = new Set(statuses.filter(({ category }) => category === 'closed').map(({ id }) => id))
    return projectActivity(chats, { closed, awaitsPermission, places })
  }, [chats, statuses, awaitsPermission, places])
  return project => {
    const { open = 0, waiting, unread, working } = activity.get(project.id) ?? {}
    return {
      icon: <ProjectTile project={project} />,
      iconColorable: false,
      label: String(open),
      dot: waiting ? t('session.runState.needsYou') : unread ? t('runs.unread') : undefined,
      mark: working ? <span title={t('session.runState.working')} className="flex shrink-0"><Spinner className="text-label-sm text-accent" /></span> : undefined,
    }
  }
}
