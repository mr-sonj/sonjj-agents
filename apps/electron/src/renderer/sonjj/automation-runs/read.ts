import { atom } from 'jotai'
import { sessionAtomFamily, sessionMetaMapAtom } from '@/atoms/sessions'

/**
 * Marks chats as read at once, before the server has. Both in the list and in the chats themselves:
 * the next event of a chat rebuilds its row in the list from the chat.
 */
export const markChatsReadAtom = atom(null, (get, set, ids: readonly string[]) => {
  const metas = new Map(get(sessionMetaMapAtom))
  for (const id of ids) {
    const chat = get(sessionAtomFamily(id))
    if (chat) set(sessionAtomFamily(id), { ...chat, hasUnread: false })
    const meta = metas.get(id)
    if (meta) metas.set(id, { ...meta, hasUnread: false })
  }
  set(sessionMetaMapAtom, metas)
})
