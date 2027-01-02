/** What goes on in each project, from its chats. */

import type { RunPlaces } from '@craft-agent/shared/sonjj/automation-runs'
import type { SessionMeta } from '@/atoms/sessions'

export interface ProjectActivity {
  /** Chats that are not finished, without those nested in another */
  open: number
  /** Something there waits for the user */
  waiting: boolean
  unread: boolean
  working: boolean
}

export interface ChatFacts {
  /** Ids of the statuses that mean finished */
  closed: ReadonlySet<string>
  awaitsPermission: ReadonlySet<string>
  places: RunPlaces
}

/** `chats`: without the archived ones. Projects without chats are not in it. */
export function projectActivity(chats: readonly SessionMeta[], { closed, awaitsPermission, places }: ChatFacts): Map<string, ProjectActivity> {
  const projects = new Map<string, ProjectActivity>()
  for (const chat of chats) {
    if (!chat.projectId) continue
    let project = projects.get(chat.projectId)
    if (!project) projects.set(chat.projectId, project = { open: 0, waiting: false, unread: false, working: false })
    // An agent can be at work, or stuck, in any chat
    const isStuck = awaitsPermission.has(chat.id)
    project.waiting ||= isStuck
    project.working ||= !isStuck && chat.isProcessing === true
    if (closed.has(chat.sessionStatus ?? '') || places.quiet.has(chat.id)) continue
    if (!chat.parentSessionId) project.open++
    project.unread ||= chat.hasUnread === true
    project.waiting ||= !chat.isProcessing && (places.attention.has(chat.id) || chat.lastMessageRole === 'plan' || chat.sessionStatus === 'needs-review')
  }
  return projects
}
