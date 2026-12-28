import type { SessionMeta } from '@/atoms/sessions'
import type { SessionStatus } from '@/config/session-status-config'
import { NoStatusIcon } from './NoStatusIcon'

/** Stands for "no status" in filters and routes, where an empty ID cannot be written (`state/`). Never stored on a chat. */
export const NO_STATUS = '__none__'

/** The ID a status filter compares a chat with. */
export function statusFilterId(session: Pick<SessionMeta, 'sessionStatus'>): string {
  return session.sessionStatus || NO_STATUS
}

/** The status a chat made under a filter gets. */
export function statusFromFilter(id: string | undefined): string | undefined {
  return id === NO_STATUS ? undefined : id
}

/** "No status" as an entry of the filter menus and the sidebar. */
export function noStatusEntry(label: string): SessionStatus {
  return { id: NO_STATUS, label, icon: <NoStatusIcon />, iconColorable: false, resolvedColor: '' }
}
