import { expect, test } from 'bun:test'
import { buildCompoundRoute, buildRouteFromNavigationState, isCompoundRoute, parseCompoundRoute, parseRouteToNavigationState } from '../route-parser'
import { getNavigationStateKey, parseNavigationStateKey } from '../types'
import { routes } from '../routes'

test.each([routes.view.runs(), routes.view.runs('abc')])('%s survives a round trip', route => {
  expect(isCompoundRoute(route)).toBe(true)
  expect(buildCompoundRoute(parseCompoundRoute(route)!)).toBe(route)
  const state = parseRouteToNavigationState(route)!
  expect(state).toMatchObject({ navigator: 'sessions', filter: { kind: 'automationRuns' } })
  expect(buildRouteFromNavigationState(state)).toBe(route)
})

test('the list is restored from its key', () => {
  const state = parseRouteToNavigationState('runs')!
  expect(parseNavigationStateKey(getNavigationStateKey(state))).toMatchObject({ navigator: 'sessions', filter: { kind: 'automationRuns' } })
})
