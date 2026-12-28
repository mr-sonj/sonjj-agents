import { expect, it } from 'bun:test'
import type { FilterMode } from '@/components/app-shell/inherited-filter-params'
import { chatOfProject, withNewChat, withoutFilters, withOnlyProject } from './view-filters'

type Modes = Record<string, FilterMode>
const filters: Record<string, { statuses: Modes; labels: Modes; projects?: Modes; groupingMode?: string }> = {
  allSessions: { statuses: { done: 'include' }, labels: { bug: 'exclude' }, projects: { p1: 'include' }, groupingMode: 'status' },
  'state:todo': { statuses: {}, labels: {}, projects: { p2: 'include' } },
}

it('clears the filters of the list that is opened, and keeps its grouping and the other lists', () => {
  const next = withoutFilters(filters, 'allSessions')
  expect(next.allSessions).toEqual({ statuses: {}, labels: {}, projects: {}, groupingMode: 'status' })
  expect(next['state:todo']).toBe(filters['state:todo']!)
})

it('changes nothing for a list without filters', () => {
  expect(withoutFilters(filters, 'flagged')).toBe(filters)
  const cleared = withoutFilters(filters, 'allSessions')
  expect(withoutFilters(cleared, 'allSessions')).toBe(cleared)
})

it('shows all chats of one project, whatever the list was filtered to', () => {
  const next = withOnlyProject(filters, 'p2')
  expect(next.allSessions).toEqual({ statuses: {}, labels: {}, projects: { p2: 'include' }, groupingMode: 'status' })
  expect(withOnlyProject({}, 'p2').allSessions?.projects).toEqual({ p2: 'include' })
})

it('shows a new chat in the list it opens in', () => {
  expect(withNewChat(filters, 'allSessions', 'p2').allSessions).toEqual({
    statuses: {}, labels: { bug: 'exclude' }, projects: { p2: 'include' }, groupingMode: 'status',
  })
  // Without a project, the one All Sessions was filtered to would hide it
  expect(withNewChat(filters, 'allSessions', undefined).allSessions!.projects).toEqual({})
  expect(withNewChat(filters, 'flagged', undefined)).toBe(filters)
  // A new chat has no status, so hiding those would hide it
  const hidden: Record<string, { statuses: Record<string, 'include' | 'exclude'>; labels: Record<string, 'include' | 'exclude'> }> = { allSessions: { statuses: { __none__: 'exclude', done: 'exclude' }, labels: {} } }
  expect(withNewChat(hidden, 'allSessions', undefined).allSessions!.statuses).toEqual({ done: 'exclude' })
})

it('opens the chat on screen when it is in the project, else the latest one', () => {
  const chats = [
    { id: 'a', projectId: 'p1', lastMessageAt: 1 },
    { id: 'b', projectId: 'p1', lastMessageAt: 3 },
    { id: 'c', projectId: 'p2', lastMessageAt: 9 },
    { id: 'd', projectId: 'p1', lastMessageAt: 8, isArchived: true },
    { id: 'e', projectId: 'p1', lastMessageAt: 7, hidden: true },
  ]
  expect(chatOfProject(chats, 'p1', 'a')).toBe('a')
  expect(chatOfProject(chats, 'p1', 'c')).toBe('b')
  expect(chatOfProject(chats, 'p1', 'd')).toBe('b')
  expect(chatOfProject(chats, 'p3', 'c')).toBeUndefined()
})
