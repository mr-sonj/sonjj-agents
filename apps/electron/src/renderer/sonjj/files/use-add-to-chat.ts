import * as React from 'react'
import { useAtomValue } from 'jotai'
import type { FileEntry } from '@craft-agent/shared/sonjj/files/types'
import { focusedSessionIdAtom } from '@/atoms/panel-stack'
import { useAppShellContext } from '@/context/AppShellContext'
import { navigate, routes } from '@/lib/navigate'
import type { FilesStore } from './store'

/** As the chat's own `@` menu writes it. */
export function mentionOf({ path, kind }: Pick<FileEntry, 'path' | 'kind'>): string {
  // The bracket would end the mention early
  return path.includes(']') ? path : `[${kind}:${path}]`
}

/** Put a file, or the `part` of it that is meant, at the end of what is typed in the chat on screen, or in a new one. */
export function useAddToChat(store: FilesStore) {
  const sessionId = useAtomValue(focusedSessionIdAtom)
  const { getDraft } = useAppShellContext()
  return React.useCallback(async (entry: Pick<FileEntry, 'path' | 'kind'>, part?: string) => {
    // The agent reads it from disk. What cannot be saved says so in its tab.
    await store.saveAll()
    const mention = `${mentionOf(entry)} ${part ? `${part} ` : ''}`
    if (!sessionId) {
      navigate(routes.action.newSession({ input: mention }))
    } else {
      const draft = getDraft(sessionId)
      const text = draft && !/\s$/.test(draft) ? `${draft} ${mention}` : draft + mention
      window.dispatchEvent(new CustomEvent('craft:insert-text', { detail: { sessionId, text } }))
    }
    store.uncover()
  }, [store, sessionId, getDraft])
}
