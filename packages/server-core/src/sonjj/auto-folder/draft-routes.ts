/**
 * What the router said about the message each new chat is writing, kept so the first message goes
 * where the user was shown it would. In memory only; an answer nobody gave is not kept.
 */

import type { CwdRoute } from '../../decisions/cwd-router'

/** Two drafts with the same key are routed the same. A message sent without attachments arrives with `null`. */
export function draftKey(text: string, attachments?: readonly { name: string }[] | null): string {
  return JSON.stringify([text.trim(), ...(attachments ?? []).map(attachment => attachment.name)])
}

const isAnswer = (route: CwdRoute | null): route is CwdRoute => route !== null && route.rule !== 'no_answer'

interface SessionDrafts {
  /** The latest draft asked about. */
  current?: { key: string; route: Promise<CwdRoute | null> }
  /** The one before: a sent message empties the box, a new draft, before the message itself arrives. */
  previous?: { key: string; route: Promise<CwdRoute | null> }
  /** The latest answer: what the user is looking at while a newer draft is asked about. */
  answer?: CwdRoute
}

export class DraftRoutes {
  private readonly sessions = new Map<string, SessionDrafts>()

  /** The route for a draft, asked once per draft. `null` when the router did not apply or failed. */
  ask(sessionId: string, key: string, route: () => Promise<CwdRoute | null>): Promise<CwdRoute | null> {
    const drafts = this.sessions.get(sessionId) ?? {}
    if (drafts.current?.key === key) return drafts.current.route
    const current = {
      key,
      route: route().catch(() => null).then(result => {
        // Dropped, or a newer draft was asked about meanwhile
        if (this.sessions.get(sessionId) !== drafts || drafts.current !== current) return result
        drafts.answer = isAnswer(result) ? result : undefined
        if (!drafts.answer) drafts.current = undefined
        return result
      }),
    }
    if (drafts.current) drafts.previous = drafts.current
    drafts.current = current
    this.sessions.set(sessionId, drafts)
    return current.route
  }

  /** The route of the message now sent, when it was one of the last two drafts (maybe still on its way); the session's drafts are done. */
  take(sessionId: string, key: string): Promise<CwdRoute | null> | undefined {
    const { current, previous } = this.sessions.get(sessionId) ?? {}
    const route = [current, previous].find(draft => draft?.key === key)?.route
    this.sessions.delete(sessionId)
    return route
  }

  latest(sessionId: string): CwdRoute | undefined {
    return this.sessions.get(sessionId)?.answer
  }

  drop(sessionId: string): void {
    this.sessions.delete(sessionId)
  }
}
