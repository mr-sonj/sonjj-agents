import { NO_STATUS } from '@/sonjj/optional-status'
import type { FilterMode } from '@/components/app-shell/inherited-filter-params'

interface ViewFilters {
  statuses: Record<string, FilterMode>
  labels: Record<string, FilterMode>
  projects?: Record<string, FilterMode>
}

const NONE = { statuses: {}, labels: {}, projects: {} }

/** The filters of every list, with those of one list cleared. How it is grouped stays. */
export function withoutFilters<T extends ViewFilters>(filters: Record<string, T>, list: string): Record<string, T> {
  const current = filters[list]
  if (!current || ![current.statuses, current.labels, current.projects ?? {}].some(ids => Object.keys(ids).length > 0)) return filters
  return { ...filters, [list]: { ...current, ...NONE } }
}

/** All Sessions filtered to one project and nothing else, so that no older filter hides its chats. */
export function withOnlyProject<T extends ViewFilters>(filters: Record<string, T>, projectId: string): Record<string, T> {
  return { ...filters, allSessions: { ...filters.allSessions, ...NONE, projects: { [projectId]: 'include' } } as T }
}

const excludes = (ids: Record<string, FilterMode> = {}) => Object.fromEntries(Object.entries(ids).filter(([, mode]) => mode === 'exclude'))

/** The filters with a list ready for a new chat: nothing it was narrowed to hides the chat, except the project the chat is in. Hiding chats without a status would hide it too. */
export function withNewChat<T extends ViewFilters>(filters: Record<string, T>, list: string, projectId: string | undefined): Record<string, T> {
  const current = filters[list]
  if (!current && !projectId) return filters
  const projects = projectId ? { [projectId]: 'include' } : excludes(current?.projects)
  const { [NO_STATUS]: _, ...statuses } = excludes(current?.statuses)
  return { ...filters, [list]: { ...current, statuses, labels: excludes(current?.labels), projects } as T }
}

interface Chat {
  id: string
  projectId?: string
  lastMessageAt?: number
  isArchived?: boolean
  hidden?: boolean
}

/** The chat to open with a project's list: the `current` one when it is listed there, else the latest. */
export function chatOfProject(chats: Iterable<Chat>, projectId: string, current: string | null | undefined): string | undefined {
  const listed = [...chats].filter(chat => chat.projectId === projectId && !chat.isArchived && !chat.hidden)
  const latest = listed.sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0))[0]
  return listed.some(chat => chat.id === current) ? current! : latest?.id
}
