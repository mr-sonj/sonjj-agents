import { expect, test } from 'bun:test'
import { SearchQuery } from '@codemirror/search'
import { EditorState } from '@codemirror/state'
import { matchCount, queryChange } from './find-panel'

const find = (search: string, more = {}) => new SearchQuery({ search, literal: true, ...more })

test('counts what is found, and which one is selected', () => {
  const state = EditorState.create({ doc: 'Một một MỘT', selection: { anchor: 4, head: 7 } })
  expect(matchCount(state, find('một'))).toEqual({ at: 2, total: 3, more: false })
  expect(matchCount(state, find('một', { caseSensitive: true }))).toEqual({ at: 1, total: 1, more: false })
  expect(matchCount(state, find(''))).toEqual({ at: 0, total: 0, more: false })
  // As typed, not as a pattern
  expect(matchCount(EditorState.create({ doc: 'a.b\\n' }), find('\\n')).total).toBe(1)
})

test('goes on from the selection, then from the top, and stays when there is none', () => {
  const state = EditorState.create({ doc: 'aa b aa', selection: { anchor: 3 } })
  const at = (search: string) => state.update(queryChange(state, find(search))).state.selection.main
  expect(at('aa')).toMatchObject({ from: 5, to: 7 })
  expect(at('aa b')).toMatchObject({ from: 0, to: 4 })
  expect(at('x')).toMatchObject({ from: 3, to: 3 })
})
