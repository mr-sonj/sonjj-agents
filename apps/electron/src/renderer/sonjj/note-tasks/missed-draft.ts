/** What was typed into a chat from another window or computer. The app reads the drafts only at its start and on a change of workspace. */

import * as React from 'react'
import { useStore } from 'jotai'
import type { SessionDraft } from '@craft-agent/shared/config'
import { sessionMetaMapAtom, type SessionMeta } from '@/atoms/sessions'

/** Once a message was sent, the saved draft may be that message, not removed yet. */
export const isUnstarted = (meta: SessionMeta | undefined) =>
  !!meta && !meta.isProcessing && !meta.messageCount && !meta.lastMessageRole && !meta.lastFinalMessageId

/** Null when there is nothing to fill in. Files that go with it cannot be: without them the text would be saved alone, and they would be lost. */
export const textToFill = (saved: SessionDraft | null, typed: string, meta: SessionMeta | undefined): string | null =>
  saved?.text && !saved.attachments?.length && !typed && isUnstarted(meta) ? saved.text : null

/** Fills in the message of a chat that another window made, such as one from a task. `fill` is as if the user typed it. */
export function useMissedDraft(sessionId: string, getDraft: (sessionId: string) => string, fill: (text: string) => void) {
  const store = useStore()
  React.useEffect(() => {
    const meta = () => store.get(sessionMetaMapAtom).get(sessionId)
    if (getDraft(sessionId) || !isUnstarted(meta())) return
    let stale = false
    window.electronAPI.getDraft(sessionId).then(saved => {
      const text = stale ? null : textToFill(saved, getDraft(sessionId), meta())
      if (text) fill(text)
    }, () => {})
    return () => { stale = true }
  }, [sessionId, getDraft, fill, store])
}
