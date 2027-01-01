import { expect, it } from 'bun:test'
import { createStore } from 'jotai'
import { extractSessionMeta, sessionAtomFamily, sessionMetaMapAtom } from '@/atoms/sessions'
import { handleSessionMetadataChanged } from '@/event-processor/handlers/session'
import type { Session } from '../../../shared/types'
import { markChatsReadAtom } from './read'

const run = (id: string) => ({ id, workspaceId: 'ws', messages: [], hasUnread: true, triggeredBy: { automationId: 'm', failed: true } }) as unknown as Session

it('stays read when the server then takes the failure off the run', () => {
  const store = createStore()
  const runs = [run('a'), run('b')]
  for (const chat of runs) store.set(sessionAtomFamily(chat.id), chat)
  store.set(sessionMetaMapAtom, new Map(runs.map(chat => [chat.id, extractSessionMeta(chat)])))

  store.set(markChatsReadAtom, ['a'])
  expect(store.get(sessionMetaMapAtom).get('a')?.hasUnread).toBe(false)
  expect(store.get(sessionMetaMapAtom).get('b')?.hasUnread).toBe(true)

  const { state } = handleSessionMetadataChanged(
    { session: store.get(sessionAtomFamily('a'))!, streaming: null },
    { type: 'session_metadata_changed', sessionId: 'a', changes: { triggeredBy: { automationId: 'm' } } },
  )
  expect(extractSessionMeta(state.session)).toMatchObject({ hasUnread: false, triggeredBy: { automationId: 'm' } })
})
