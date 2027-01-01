import { expect, it } from 'bun:test'
import type { LoadedSource } from '../../../shared/types'
import { sourceTypes } from './source-types'

const sources = (...types: string[]) => types.map(type => ({ config: { type } }) as Pick<LoadedSource, 'config'>)

it('counts the types there are', () => {
  expect(sourceTypes(sources('mcp', 'api', 'mcp'))).toEqual([{ type: 'api', count: 1 }, { type: 'mcp', count: 2 }])
})
it('offers nothing when there is nothing to choose between', () => {
  expect(sourceTypes([])).toEqual([])
  expect(sourceTypes(sources('mcp', 'mcp'))).toEqual([])
})
it('keeps the listed type, so that a link to an empty one has a way back to all', () => {
  expect(sourceTypes(sources('mcp'), 'local')).toEqual([{ type: 'mcp', count: 1 }, { type: 'local', count: 0 }])
  expect(sourceTypes([], 'api')).toEqual([{ type: 'api', count: 0 }])
})
