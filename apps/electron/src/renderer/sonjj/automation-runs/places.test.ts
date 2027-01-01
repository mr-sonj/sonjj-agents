import { expect, it } from 'bun:test'
import { createStore } from 'jotai'
import { sessionMetaMapAtom, type SessionMeta } from '@/atoms/sessions'
import { sessionMatchesCurrentFilter } from '@/hooks/useSessionSearch'
import { groupByAutomation } from './groups'
import { NO_STATUS } from '@/sonjj/optional-status/status-filter'
import { awaitingPermissionAtom, inAllSessions, inStatusList, runPlacesAtom } from './places'

const chat = (id: string, more: Partial<SessionMeta> = {}): SessionMeta => ({ id, workspaceId: 'ws', ...more })
const mine = chat('mine', { hasUnread: true })
const good = chat('good', { triggeredBy: {}, hasUnread: true })
const bad = chat('bad', { triggeredBy: { failed: true } })
const old = chat('old', { triggeredBy: { failed: true }, hasUnread: true, isArchived: true })
const all = [mine, good, bad, old]

function places(waiting: string[] = []) {
  const store = createStore()
  store.set(sessionMetaMapAtom, new Map(all.map(c => [c.id, c])))
  store.set(awaitingPermissionAtom, new Set(waiting))
  return store.get(runPlacesAtom)
}
const listed = (waiting: string[] = [], open: string[] = []) => all.filter(c => inAllSessions(c, places(waiting), new Set(open))).map(c => c.id)

it('lists the chats of the user and the runs that need them', () => {
  expect(listed()).toEqual(['mine', 'bad'])
  expect(listed(['good'])).toEqual(['mine', 'good', 'bad'])
})
it('keeps the run that is open', () => {
  expect(listed([], ['good'])).toEqual(['mine', 'good', 'bad'])
})
it('filters the list of runs', () => {
  const match = (kind: 'automationRuns' | 'allSessions') => all.filter(c => sessionMatchesCurrentFilter(c, { kind }, { runPlaces: places(), runGrouping: groupByAutomation([], new Map()) })).map(c => c.id)
  expect(match('automationRuns')).toEqual(['good', 'bad'])
  expect(match('allSessions')).toEqual(['mine', 'bad'])
})
it('leaves the runs that need nothing out of No status, and lists a run under the status it was given', () => {
  const under = (statusId: string, chats: SessionMeta[], open: string[] = []) => chats.filter(c => inStatusList(c, statusId, places(), new Set(open))).map(c => c.id)
  expect(under(NO_STATUS, all)).toEqual(['mine', 'bad'])
  expect(under(NO_STATUS, all, ['good'])).toEqual(['mine', 'good', 'bad'])
  expect(under('done', [{ ...good, sessionStatus: 'done' }, mine])).toEqual(['good'])
})
