import { expect, it } from 'bun:test'
import { handleSessionMetadataChanged } from '@/event-processor/handlers/session'
import type { SessionMetadataChangedEvent, SessionState } from '@/event-processor/types'
import { isOnBoard } from './on-board'

const after = (changes: SessionMetadataChangedEvent['changes']) => {
  const state = { session: { id: 'a', kanbanColumn: 'in-progress' }, streaming: null } as unknown as SessionState
  return handleSessionMetadataChanged(state, { type: 'session_metadata_changed', sessionId: 'a', changes }).state.session
}

it('takes the card off the board when the column is cleared', () => {
  expect(after({ kanbanColumn: null }).kanbanColumn).toBeUndefined()
  expect(isOnBoard(after({ kanbanColumn: null }))).toBe(false)
})

it('keeps or moves the card otherwise', () => {
  expect(after({ taskNodeCount: 3 })).toMatchObject({ kanbanColumn: 'in-progress', taskNodeCount: 3 })
  expect(after({ kanbanColumn: 'done' }).kanbanColumn).toBe('done')
})
