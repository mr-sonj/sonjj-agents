import type { SessionMeta } from '@/atoms/sessions'

/** Whether a session has a card on the board: it was given a status, dragged to a column, or runs a task. A plain chat has none. */
export function isOnBoard(meta: Pick<SessionMeta, 'sessionStatus' | 'kanbanColumn' | 'taskSlug'>): boolean {
  return Boolean(meta.sessionStatus || meta.kanbanColumn || meta.taskSlug)
}
