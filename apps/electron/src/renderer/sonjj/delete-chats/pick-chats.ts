import type { SessionMeta } from '@/atoms/sessions'
import { getSessionStatus } from '@/utils/session'

export const ARCHIVED = 'archived:'
export const AGES = ['any', 'today', 'yesterday', 'beforeToday', 'week', 'month', 'quarter'] as const
export type Age = (typeof AGES)[number]

/** Where a chat is filed: with the archived ones, else under its status ('' for none). */
export function bucketOf(chat: Pick<SessionMeta, 'isArchived' | 'sessionStatus'>): string {
  return chat.isArchived ? ARCHIVED : getSessionStatus(chat)
}

/** The chats to pick from by status. Without the quiet runs of automations that have none: no list but that of the runs shows them. */
export function pickable(chats: readonly SessionMeta[], quietRuns: ReadonlySet<string>): SessionMeta[] {
  return chats.filter(chat => bucketOf(chat) !== '' || !quietRuns.has(chat.id))
}

/** Midnight `days` days before today, in local time (days are not always 24 hours long). */
function midnight(now: number, days: number): number {
  const date = new Date(now)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - days).getTime()
}

function matchesAge(chat: SessionMeta, age: Age, now: number): boolean {
  const at = chat.lastMessageAt ?? chat.createdAt ?? 0
  switch (age) {
    case 'any': return true
    case 'today': return at >= midnight(now, 0)
    case 'yesterday': return at >= midnight(now, 1) && at < midnight(now, 0)
    case 'beforeToday': return at < midnight(now, 0)
    case 'week': return at < midnight(now, 7)
    case 'month': return at < midnight(now, 30)
    case 'quarter': return at < midnight(now, 90)
  }
}

export function filterChats(chats: readonly SessionMeta[], buckets: ReadonlySet<string>, age: Age, now = Date.now()): SessionMeta[] {
  return chats.filter(chat => buckets.has(bucketOf(chat)) && matchesAge(chat, age, now))
}

/** The chats that are at work: running themselves, or through a chat under them (a task's main chat is idle while its steps run). */
export function runningChats(all: ReadonlyMap<string, SessionMeta>): Set<string> {
  const running = new Set<string>()
  for (const chat of all.values()) {
    if (!chat.isProcessing) continue
    for (let at: SessionMeta | undefined = chat; at && !running.has(at.id); at = at.parentSessionId ? all.get(at.parentSessionId) : undefined) {
      running.add(at.id)
    }
  }
  return running
}

/** What deleting `chats` would really delete: never one that is at work, flagged ones only when asked to. */
export function splitChats(chats: readonly SessionMeta[], withFlagged: boolean, atWork: ReadonlySet<string>) {
  const idle = chats.filter(chat => !atWork.has(chat.id))
  return {
    doomed: withFlagged ? idle : idle.filter(chat => !chat.isFlagged),
    flagged: idle.filter(chat => chat.isFlagged).length,
    running: chats.length - idle.length,
  }
}
