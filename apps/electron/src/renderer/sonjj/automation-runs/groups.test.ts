import { expect, it } from 'bun:test'
import type { SessionMeta } from '@/atoms/sessions'
import { sessionMatchesCurrentFilter } from '@/hooks/useSessionSearch'
import { placeRuns } from '@craft-agent/shared/sonjj/automation-runs'
import { DELETED, groupByAutomation, listAutomationRuns, runStartedAt } from './groups'

const chat = (id: string, lastMessageAt: number, more: Partial<SessionMeta> = {}): SessionMeta => ({ id, workspaceId: 'ws', lastMessageAt, ...more })
const prompt = [{ type: 'prompt' }]
const automations = [{ id: 'm1', name: 'Report', actions: prompt }, { id: 'm2', name: 'Inbox', actions: prompt }]
const list = [
  chat('gone', 9, { triggeredBy: { automationId: 'old', automationName: 'Old' } }),
  chat('i1', 8, { triggeredBy: { automationId: 'm2', automationName: 'Former name' } }),
  chat('r1', 7, { triggeredBy: { automationId: 'm1' } }),
  chat('test', 6, { triggeredBy: { automationName: 'Report' } }),
  chat('nested', 5, { parentSessionId: 'i1' }),
]

const grouping = groupByAutomation(automations, new Map(list.map(c => [c.id, c])))
const rows = (chats: SessionMeta[], more: typeof automations = [], waiting: string[] = []) =>
  listAutomationRuns([...automations, ...more], chats, placeRuns(chats, id => waiting.includes(id)), grouping)

it('lists the automations in their own order with their runs, deleted ones at the end', () => {
  expect(rows(list).map(row => [row.automationId, row.chatIds.join()])).toEqual([['m1', 'r1,test'], ['m2', 'i1,nested'], [DELETED, 'gone']])
})
it('lists an automation that never ran when it can start a chat', () => {
  const more = [{ id: 'm3', name: 'New', actions: prompt }, { id: 'm4', name: 'Hook', actions: [{ type: 'webhook' }] }]
  expect(rows(list, more).map(row => row.automationId)).toEqual(['m1', 'm2', 'm3', DELETED])
})
it('tells what the runs of an automation hold', () => {
  const chats = [...list, chat('bad', 1, { triggeredBy: { automationId: 'm1', failed: true }, hasUnread: true })]
  expect(rows(chats)[0]).toEqual({ automationId: 'm1', chatIds: ['r1', 'test', 'bad'], attention: 1, unread: true })
})
it('tells when the latest run of an automation started', () => {
  const at = (id: string, timestamp: number) => chat(id, 99, { triggeredBy: { automationId: 'm1', timestamp } })
  expect(rows([at('a', 5), at('b', 8), at('c', 2)]).map(row => row.lastRun)).toEqual([8, undefined])
})
it('filters the chats of one automation, with the chats nested in its runs', () => {
  const runPlaces = placeRuns(list, () => false)
  const of = (automationId?: string) => list.filter(c => sessionMatchesCurrentFilter(c, { kind: 'automationRuns', automationId }, { runPlaces, runGrouping: grouping })).map(c => c.id)
  expect(of('m2')).toEqual(['i1', 'nested'])
  expect(of(DELETED)).toEqual(['gone'])
  // The list of an automation that was deleted while it was open
  expect(of('old')).toEqual(['gone'])
  expect(of()).toHaveLength(list.length)
})
it('keeps the names of runs apart from the deleted ones while the automations could not be read', () => {
  const chats = [...list, chat('test2', 4, { triggeredBy: { automationName: 'Only tested' } })]
  const unread = groupByAutomation([], new Map(chats.map(c => [c.id, c])), false)
  const found = listAutomationRuns([], chats, placeRuns(chats, () => false), unread)
  expect(found.map(row => [unread.nameOf(row.automationId), row.chatIds.join()])).toEqual([
    ['Old', 'gone'], ['Former name', 'i1,nested'], ['m1', 'r1'], ['Report', 'test'], ['Only tested', 'test2'],
  ])
})
it('tells runs apart by when they started, unless the user named them', () => {
  const run = (name: string) => chat('a', 9, { name, createdAt: 5, triggeredBy: { automationName: 'Report', timestamp: 6 } })
  expect(runStartedAt(run('Report'))).toBe(6)
  expect(runStartedAt(run('My name'))).toBeUndefined()
  expect(runStartedAt(chat('mine', 9, { name: 'Mine' }))).toBeUndefined()
})
