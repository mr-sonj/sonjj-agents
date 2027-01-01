import { expect, it } from 'bun:test'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { LinkItem } from '@/components/app-shell/LeftSidebar'
import type { TFunction } from 'i18next'
import { setupI18n } from '@craft-agent/shared/i18n'
import { DELETED, type AutomationRuns } from './groups'
import { runsNavItems } from './runs-nav'

// The ages are in the language of the app
setupI18n([])

const row = (automationId: string, count: number, more: Partial<AutomationRuns> = {}): AutomationRuns =>
  ({ automationId, chatIds: Array.from({ length: count }, (_, i) => `${automationId}-${i}`), attention: 0, unread: false, ...more })
const items = (listed: { automationId?: string } | null = {}) => (runsNavItems({
  t: ((key: string) => key) as TFunction,
  rows: [row('m1', 400, { unread: true, lastRun: Date.now() - 2 * 3_600_000 - 5000 }), row('m2', 0), row('m3', 2, { lastRun: 1 }), row(DELETED, 3)],
  automations: [
    { id: 'm1', name: 'Report', event: 'SchedulerTick', enabled: true },
    { id: 'm2', name: 'Inbox', event: 'LabelAdd', enabled: true },
    { id: 'm3', name: 'Old', event: 'LabelAdd', enabled: false },
  ],
  nameOf: id => ({ m1: 'Report', m2: 'Inbox', m3: 'Old' })[id],
  listed,
  onOpen: () => {},
  onMarkAllRead: () => {},
}).filter(item => !('type' in item)) as LinkItem[])

it('shows all runs, then when each automation last ran, or that it is paused', () => {
  expect(items().map(({ title, label, dot }) => [title, label, dot])).toEqual([
    ['runs.all', '405', undefined], ['Report', '2h', 'runs.unread'], ['Inbox', undefined, undefined],
    ['Old', 'automations.pausedTitle', undefined], ['runs.deletedAutomations', '3', undefined],
  ])
})
it('marks the row whose runs are listed', () => {
  const marked = (listed: { automationId?: string } | null) => items(listed).filter(({ variant }) => variant === 'default').map(({ id }) => id)
  expect(marked({})).toEqual(['nav:runs'])
  expect(marked({ automationId: 'm2' })).toEqual(['nav:runs:m2'])
  expect(marked(null)).toEqual([])
})
it('offers to delete the runs of an automation only when it has some', () => {
  expect(items().slice(1).map(({ contextMenu }) => contextMenu?.chatIds?.length)).toEqual([400, undefined, 2, 3])
})

it('keeps the age of an automation whose chats are gone, and survives a name that is not text', () => {
  const [, item] = (runsNavItems({
    t: ((key: string) => key) as TFunction,
    rows: [row('m1', 0)],
    automations: [{ id: 'm1', name: 2027 as unknown as string, event: 'SchedulerTick', enabled: true, lastExecutedAt: Date.now() - 3 * 3_600_000 - 5000 }],
    nameOf: () => '2027', listed: null, onOpen: () => {}, onMarkAllRead: () => {},
  }).filter(entry => !('type' in entry)) as LinkItem[])
  expect(item?.label).toBe('3h')
  expect(renderToStaticMarkup(item?.icon as ReactElement)).toContain('>2<')
})
