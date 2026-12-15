import { describe, expect, it } from 'bun:test'
import { toFolderTree } from '../auto-working-directory-tree'

describe('auto working directory: folder tree', () => {
  it('puts each folder right below the nearest listed folder holding it, ordered by path segment', () => {
    const rows = toFolderTree([{ path: 'a/b-x' }, { path: 'a/b/c/d' }, { path: 'a/b' }, { path: 'z' }, { path: 'a/b/e' }])
    expect(rows.map(row => [row.item.path, row.depth, row.label])).toEqual([
      ['a/b', 0, 'a/b'],
      ['a/b/c/d', 1, 'c/d'],
      ['a/b/e', 1, 'e'],
      ['a/b-x', 0, 'a/b-x'],
      ['z', 0, 'z'],
    ])
  })

  it('does not take a folder whose name starts like another for its child', () => {
    expect(toFolderTree([{ path: 'sites/x' }, { path: 'site' }]).map(row => [row.item.path, row.depth])).toEqual([
      ['site', 0],
      ['sites/x', 0],
    ])
  })

  it('keeps the other fields of each item and is empty for no folders', () => {
    expect(toFolderTree([{ path: 'a', skills: 2 }])[0]!.item).toEqual({ path: 'a', skills: 2 })
    expect(toFolderTree([])).toEqual([])
  })
})
