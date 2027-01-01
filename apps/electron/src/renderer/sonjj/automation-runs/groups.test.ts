import { expect, it } from 'bun:test'
import type { SessionMeta } from '@/atoms/sessions'
import { paginateFamilies } from '@/hooks/useSessionSearch'
import { buildSessionFamilies } from '@/utils/session-tree'
import { groupByAutomation, runGroups } from './groups'

const chat = (id: string, lastMessageAt: number, more: Partial<SessionMeta> = {}): SessionMeta => ({ id, workspaceId: 'ws', lastMessageAt, ...more })
const automations = [{ id: 'm1', name: 'Report' }, { id: 'm2', name: 'Inbox' }]
const list = [
  chat('gone', 9, { triggeredBy: { automationId: 'old', automationName: 'Old' } }),
  chat('i1', 8, { triggeredBy: { automationId: 'm2', automationName: 'Former name' } }),
  chat('r1', 7, { triggeredBy: { automationId: 'm1' } }),
  chat('test', 6, { triggeredBy: { automationName: 'Report' } }),
  chat('nested', 5, { parentSessionId: 'i1' }),
]

/** The groups as the list shows them. */
function shown(chats: SessionMeta[], collapsed: string[] = [], limit = 20) {
  const grouping = groupByAutomation(automations, new Map(list.map(c => [c.id, c])))
  const families = buildSessionFamilies(chats)
  const page = paginateFamilies(families, limit, new Set(collapsed), grouping.keyOf, new Set())
  return runGroups(page.rows, families.map(family => family.view), page.collapsedGroupsMeta, grouping, 'Deleted')
    .map(group => [group.label, group.items.map(row => row.item.id).join(), group.collapsedCount ?? null, group.collapsible])
}

it('lists the runs under their automation, the last one that ran first, deleted ones at the end', () => {
  expect(shown(list)).toEqual([
    ['Inbox', 'i1,nested', null, true],
    ['Report', 'r1,test', null, true],
    ['Deleted', 'gone', null, true],
  ])
})
it('keeps a collapsed automation in its place, with its count', () => {
  expect(shown(list, ['automation-m2']).slice(0, 2)).toEqual([['Inbox', '', 2, true], ['Report', 'r1,test', null, true]])
})
it('shows each automation before the list is scrolled', () => {
  expect(shown(list, [], 1).map(([label]) => label)).toEqual(['Inbox', 'Report', 'Deleted'])
})
it('knows the automation of a nested chat whose run is filtered out', () => {
  expect(shown(list.slice(4))).toEqual([['Inbox', 'nested', null, false]])
})
