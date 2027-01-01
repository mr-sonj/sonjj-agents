import { atom } from 'jotai'
import { placeRuns, type RunPlaces } from '@craft-agent/shared/sonjj/automation-runs'
import { sessionMetaMapAtom, type SessionMeta } from '@/atoms/sessions'

/** Chats with a permission prompt that waits for an answer. Kept by App. */
export const awaitingPermissionAtom = atom<ReadonlySet<string>>(new Set<string>())

export const runPlacesAtom = atom<RunPlaces>(get => {
  const awaiting = get(awaitingPermissionAtom)
  const listed = [...get(sessionMetaMapAtom).values()].filter(chat => !chat.hidden && !chat.isArchived)
  return placeRuns(listed, id => awaiting.has(id))
})

/** Whether All Sessions lists the chat. A run that is open stays until the user moves on. */
export function inAllSessions(chat: SessionMeta, places: RunPlaces, openIds?: ReadonlySet<string>): boolean {
  return chat.isArchived !== true && (!places.quiet.has(chat.id) || openIds?.has(chat.id) === true)
}
