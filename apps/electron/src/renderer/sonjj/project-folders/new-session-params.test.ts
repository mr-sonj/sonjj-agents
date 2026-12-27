import { expect, it } from 'bun:test'
import type { FilterMode } from '@/components/app-shell/inherited-filter-params'
import { newSessionParams, shownProject } from './new-session-params'

const filter = (...entries: [string, FilterMode][]) => new Map(entries)
const projects = [{ config: { id: 'p1', slug: 'one' } }, { config: { id: 'p2', slug: 'two' } }]

it('puts a new chat in the project whose page is open', () => {
  expect(newSessionParams(null, filter(), projects, 'two')).toEqual({ project: 'p2' })
  expect(newSessionParams(null, filter(), projects, 'gone')).toBeNull()
  expect(newSessionParams(null, filter(), projects, undefined)).toBeNull()
})

it('puts it in the one project the list shows, whatever else the list is filtered by', () => {
  // Craft inherits nothing (null) once a status or a label is filtered by too
  expect(newSessionParams(null, filter(['p1', 'include'], ['p2', 'exclude']), projects, undefined)).toEqual({ project: 'p1' })
  expect(newSessionParams(null, filter(['p1', 'include'], ['p2', 'include']), projects, undefined)).toBeNull()
  expect(newSessionParams(null, filter(['p1', 'exclude']), projects, undefined)).toBeNull()
})

it('leaves what Craft inherits as it is', () => {
  expect(newSessionParams({ status: 'todo' }, filter(), projects, undefined)).toEqual({ status: 'todo' })
  expect(newSessionParams({ project: 'p1' }, filter(['p1', 'include']), projects, undefined)).toEqual({ project: 'p1' })
})

it('knows the one project the list shows', () => {
  expect(shownProject(filter(['p1', 'include'], ['p2', 'exclude']))).toBe('p1')
  expect(shownProject(filter(['p1', 'include'], ['p2', 'include']))).toBeUndefined()
  expect(shownProject(filter(['p1', 'exclude']))).toBeUndefined()
})

it('makes the chat without a project when the one the list was filtered to is gone', () => {
  expect(newSessionParams({ project: 'gone' }, filter(['gone', 'include']), projects, undefined)).toBeNull()
  expect(newSessionParams(null, filter(['gone', 'include']), projects, undefined)).toBeNull()
})
