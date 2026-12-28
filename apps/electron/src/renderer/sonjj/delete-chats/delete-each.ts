import type { SessionMeta } from '@/atoms/sessions'
import { runningChats } from './pick-chats'

/**
 * Deletes chats one by one. That takes a while, and a chat can start running meanwhile (an automation, another
 * device), so each is checked again right before it goes: the server would stop it and delete it.
 */
export async function deleteEach(ids: readonly string[], { chats, onDelete, onProgress }: {
  /** Every chat as it is now */
  chats: () => ReadonlyMap<string, SessionMeta>
  onDelete: (id: string) => Promise<unknown>
  onProgress: (done: number) => void
}): Promise<{ deleted: number; failed: number; kept: number }> {
  const result = { deleted: 0, failed: 0, kept: 0 }
  for (const [done, id] of ids.entries()) {
    onProgress(done)
    if (runningChats(chats()).has(id)) {
      result.kept++
      continue
    }
    try {
      await onDelete(id)
      result.deleted++
    } catch (err) {
      console.error('[deleteEach] Failed to delete:', id, err)
      result.failed++
    }
  }
  return result
}
