import { afterEach, beforeEach, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { getSessionFilePath, loadSession, writeSessionJsonl, type StoredSession } from '@craft-agent/shared/sessions'
import { SessionManager, createManagedSession } from '../../sessions/SessionManager.ts'
import { serializeEnvelope } from '../../transport/codec.ts'
import { listSessionsPage } from '../../sessions/list-sessions.ts'

let root: string
let sm: SessionManager
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'optional-status-'))
  sm = new SessionManager()
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function seed(id: string, fields: Partial<StoredSession>) {
  const file = getSessionFilePath(root, id)
  mkdirSync(dirname(file), { recursive: true })
  const stored = { id, workspaceRootPath: root, createdAt: 1, lastUsedAt: 1, messages: [], ...fields } as unknown as StoredSession
  writeSessionJsonl(file, stored)
  const workspace = { id: 'ws', name: 'ws', rootPath: root, createdAt: 1 } as never
  const managed = createManagedSession({ id, createdAt: 1, ...fields } as never, workspace)
  ;(sm as unknown as { sessions: Map<string, unknown> }).sessions.set(id, managed)
}

it('takes the status off, and the chat off the board', async () => {
  seed('chat', { sessionStatus: 'todo', kanbanColumn: 'in-progress' })
  await sm.setSessionStatus('chat', '')
  const saved = loadSession(root, 'chat')
  expect(saved?.sessionStatus).toBeUndefined()
  expect(saved?.kanbanColumn).toBeUndefined()
})

it('tells clients that the column is gone, also after JSON', async () => {
  seed('chat', { sessionStatus: 'todo', kanbanColumn: 'in-progress' })
  const sent: { type: string }[] = []
  sm.setEventSink((_channel, _target, event) => { sent.push(event as { type: string }) })
  await sm.setSessionStatus('chat', '')
  const event = sent.find(e => e.type === 'session_metadata_changed')
  const wire = serializeEnvelope({ id: '1', type: 'event', channel: 'x', args: [event] } as never)
  expect(JSON.parse(wire).args[0].changes).toEqual({ kanbanColumn: null })
})

it('leaves a task in its column', async () => {
  seed('task', { sessionStatus: 'todo', kanbanColumn: 'in-progress', taskSlug: 'ship-it' })
  await sm.setSessionStatus('task', '')
  expect(loadSession(root, 'task')?.kanbanColumn).toBe('in-progress')
})

it('tells agents that a chat has no status', () => {
  const sessions = [{ id: 'a' }, { id: 'b', sessionStatus: 'todo' }]
  expect(listSessionsPage(sessions, { status: 'none' }).sessions.map(s => [s.id, s.status])).toEqual([['a', 'none']])
  expect(listSessionsPage(sessions, { status: 'todo' }).sessions.map(s => s.id)).toEqual(['b'])
})
