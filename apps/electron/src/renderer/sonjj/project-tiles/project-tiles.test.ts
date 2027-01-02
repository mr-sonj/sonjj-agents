import { expect, test } from 'bun:test'
import type { SessionMeta } from '@/atoms/sessions'
import { projectActivity } from './activity'
import { textOn, tileColors } from './colors'

const chat = (id: string, more: Partial<SessionMeta> = {}): SessionMeta => ({ id, workspaceId: 'w', projectId: 'p', ...more })
const none = new Set<string>()
const facts = { closed: new Set(['done']), awaitsPermission: none, places: { runs: none, quiet: none, attention: none } }
const of = (chats: SessionMeta[], more: Partial<typeof facts> = {}) => projectActivity(chats, { ...facts, ...more }).get('p')
const calm = { open: 1, waiting: false, unread: false, working: false }

test('counts the chats that are not finished, nested ones with their parent', () => {
  expect(of([chat('a'), chat('b', { sessionStatus: 'done', hasUnread: true }), chat('c', { parentSessionId: 'a' }), chat('d', { projectId: undefined })])).toEqual(calm)
  expect(of([chat('a', { projectId: 'q' })])).toBeUndefined()
})

test('says what waits for the user and where an agent works', () => {
  expect(of([chat('a', { hasUnread: true })])).toEqual({ ...calm, unread: true })
  expect(of([chat('a', { sessionStatus: 'needs-review' })])).toEqual({ ...calm, waiting: true })
  expect(of([chat('a', { lastMessageRole: 'plan' })])).toEqual({ ...calm, waiting: true })
  // The user answered: it is the agent's turn
  expect(of([chat('a', { lastMessageRole: 'plan', isProcessing: true })])).toEqual({ ...calm, working: true })
  expect(of([chat('a', { isProcessing: true })], { awaitsPermission: new Set(['a']) })).toEqual({ ...calm, waiting: true })
})

test('a run that went well only shows while it runs', () => {
  const places = { runs: new Set(['a']), quiet: new Set(['a']), attention: none }
  expect(of([chat('a', { hasUnread: true, isProcessing: true })], { places })).toEqual({ ...calm, open: 0, working: true })
})

test('a project keeps its color when another one is added', () => {
  const old = [{ id: 'a', createdAt: 1 }, { id: 'b', createdAt: 2 }]
  const before = tileColors(old)
  const after = tileColors([{ id: 'c', createdAt: 3, color: '#f59e0b' }, ...old])
  expect([after.get('a'), after.get('b')]).toEqual([before.get('a'), before.get('b')])
  expect(before.get('a')).not.toEqual(before.get('b'))
  expect(after.get('c')).toEqual({ background: '#f59e0b', text: 'black' })
})

test('the initial can be read on any color', () => {
  expect([textOn('#000'), textOn('#fff'), textOn('#1e293b'), textOn('teal')]).toEqual(['white', 'black', 'white', 'white'])
})
