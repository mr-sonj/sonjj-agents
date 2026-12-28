import { describe, expect, it } from 'bun:test'
import { sessionMatchesCurrentFilter } from '@/hooks/useSessionSearch'
import type { SessionMeta } from '@/atoms/sessions'
import { buildRouteFromNavigationState, parseRouteToNavigationState } from '../../../shared/route-parser'
import { routes } from '../../../shared/routes'
import { NO_STATUS, statusFromFilter } from './status-filter'

const plain = { id: 'a', workspaceId: 'w' } as SessionMeta
const todo = { ...plain, id: 'b', sessionStatus: 'todo' } as SessionMeta

describe('the No status filter', () => {
  it('shows only chats without a status', () => {
    const list = { kind: 'state', stateId: NO_STATUS } as const
    expect([plain, todo].map(s => sessionMatchesCurrentFilter(s, list))).toEqual([true, false])
    const all = { kind: 'allSessions' } as const
    const only = (mode: 'include' | 'exclude') =>
      [plain, todo].map(s => sessionMatchesCurrentFilter(s, all, { statusFilter: new Map([[NO_STATUS, mode]]) }))
    expect(only('include')).toEqual([true, false])
    expect(only('exclude')).toEqual([false, true])
  })

  it('survives the route', () => {
    const state = parseRouteToNavigationState(routes.view.state(NO_STATUS))
    expect(state).toMatchObject({ navigator: 'sessions', filter: { kind: 'state', stateId: NO_STATUS } })
    expect(buildRouteFromNavigationState(state!)).toBe(routes.view.state(NO_STATUS))
  })

  it('is never written to a new chat', () => {
    expect(statusFromFilter(NO_STATUS)).toBeUndefined()
    expect(statusFromFilter('todo')).toBe('todo')
  })
})
