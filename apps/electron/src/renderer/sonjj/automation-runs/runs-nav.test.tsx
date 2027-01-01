import { expect, it } from 'bun:test'
import type { TFunction } from 'i18next'
import { DELETED, type AutomationRuns } from './groups'
import { runsNavItems } from './runs-nav'

const row = (automationId: string, count: number, more: Partial<AutomationRuns> = {}): AutomationRuns =>
  ({ automationId, chatIds: Array.from({ length: count }, (_, i) => `${automationId}-${i}`), attention: 0, unread: false, ...more })
const items = (listed: { automationId?: string } | null = {}) => runsNavItems({
  t: ((key: string) => key) as TFunction,
  rows: [row('m1', 400, { unread: true }), row('m2', 0), row(DELETED, 3)],
  automations: [{ id: 'm1', event: 'SchedulerTick' }, { id: 'm2', event: 'LabelAdd' }],
  nameOf: id => ({ m1: 'Report', m2: 'Inbox' })[id],
  listed,
  onOpen: () => {},
  onMarkAllRead: () => {},
})

it('shows all runs and one row per automation, however many runs it has', () => {
  expect(items().map(({ title, label, dot }) => [title, label, dot])).toEqual([
    ['runs.all', '403', undefined], ['Report', '400', 'runs.unread'], ['Inbox', '0', undefined], ['runs.deletedAutomations', '3', undefined],
  ])
})
it('marks the row whose runs are listed', () => {
  const marked = (listed: { automationId?: string } | null) => items(listed).filter(({ variant }) => variant === 'default').map(({ id }) => id)
  expect(marked({})).toEqual(['nav:runs'])
  expect(marked({ automationId: 'm2' })).toEqual(['nav:runs:m2'])
  expect(marked(null)).toEqual([])
})
it('offers to delete the runs of an automation only when it has some', () => {
  expect(items().slice(1).map(({ contextMenu }) => contextMenu?.chatIds?.length)).toEqual([400, undefined, 3])
})
