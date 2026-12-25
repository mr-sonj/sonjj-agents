import { expect, it } from 'bun:test'
import { splitFolderPath } from './split-folder-path'

it('splits a folder path into its parent and name', () => {
  expect(splitFolderPath('/vault/03-Workspace/proxy/')).toEqual({ parent: '/vault/03-Workspace', name: 'proxy' })
  expect(splitFolderPath('/proxy')).toEqual({ parent: '/', name: 'proxy' })
  expect(splitFolderPath('C:\\work\\My App')).toEqual({ parent: 'C:\\work', name: 'My App' })
  expect(splitFolderPath('C:\\app')).toEqual({ parent: 'C:\\', name: 'app' })
  expect(splitFolderPath('/').name).toBe('')
})
