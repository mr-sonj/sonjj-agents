import { expect, test } from 'bun:test'
import { buildCompoundRoute, buildRouteFromNavigationState, isCompoundRoute, parseCompoundRoute, parseRouteToNavigationState } from '../route-parser'
import { getNavigationStateKey, parseNavigationStateKey } from '../types'
import { routes } from '../routes'

test.each([routes.view.runs(), routes.view.runs(undefined, 'abc'), routes.view.runs('m1'), routes.view.runs('m1', 'abc')])('%s survives a round trip', route => {
  expect(isCompoundRoute(route)).toBe(true)
  expect(buildCompoundRoute(parseCompoundRoute(route)!)).toBe(route)
  const state = parseRouteToNavigationState(route)!
  expect(state).toMatchObject({ navigator: 'sessions', filter: { kind: 'automationRuns' } })
  expect(buildRouteFromNavigationState(state)).toBe(route)
})

test.each([routes.view.runs(), routes.view.runs('m1')])('the list %s is restored from its key', route => {
  const state = parseRouteToNavigationState(route)!
  expect(parseNavigationStateKey(getNavigationStateKey(state))).toMatchObject({ navigator: 'sessions', filter: state.navigator === 'sessions' ? state.filter : {} })
})
