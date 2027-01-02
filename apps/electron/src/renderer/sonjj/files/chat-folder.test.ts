import { expect, test } from 'bun:test'
import type { FilesApi } from './api'
import { mayChangeFiles, paced } from './agent-changes'
import { belongsIn, chatFolderIn, foldersAbove } from './chat-folder'
import { shownTab } from './list-tab'
import { FilesStore } from './store'

const store = new FilesStore((async (op: string, { path }: { path: string }) => {
  if (op === 'root') return { name: 'notes', path: '/n', kind: 'folder' }
  if (op === 'list' && path.toLowerCase() === '/n') return [{ name: 'Work', path: '/n/Work', kind: 'folder' }, { name: 'a.md', path: '/n/a.md', kind: 'file' }]
  if (op === 'resolveLink') return null
  throw new Error(op)
}) as unknown as FilesApi)

test('the folder of a chat is spelled as in the tree', async () => {
  expect(await chatFolderIn(store, '/n', '/n/work/')).toBe('/n/Work')
  expect(await chatFolderIn(store, '/n', '/n/')).toBe('/n')
})

test('it is not in the tree when it is elsewhere, gone or a file', async () => {
  for (const folder of ['/other', '/n/gone', '/n/a.md']) expect(await chatFolderIn(store, '/n', folder)).toBeNull()
})

test('a folder that is gone is told from one elsewhere', () => {
  expect(belongsIn('/n', '/n/gone/')).toBe(true)
  for (const folder of ['/other', '/notes', '/n/../other']) expect(belongsIn('/n', folder)).toBe(false)
  expect(belongsIn('D:\\n', 'd:\\n\\gone')).toBe(true)
})

test('the chats are shown in place of the tasks where there are none', () => {
  expect(shownTab('tasks', false, false)).toBe('chats')
  expect(shownTab('tasks', true, false)).toBe('tasks')
  // The checklist is part of Home
  expect(shownTab('tasks', true, true)).toBe('chats')
  expect(shownTab('files', false, true)).toBe('files')
})

test('the folders above tell one folder from another with its name', () => {
  expect(foldersAbove('/n/clients/acme/docs', '/n')).toBe('clients/acme')
  expect(foldersAbove('/n/docs', '/n')).toBe('')
  expect(foldersAbove('D:\\a\\docs', 'D:\\')).toBe('a')
})

test('the disk is looked at soon after a tool, then not more than once in a while', async () => {
  let looks = 0
  const { ask, stop } = paced(() => { looks++ }, 900)
  ask()
  ask()
  await Bun.sleep(400)
  expect(looks).toBe(1)
  ask()
  await Bun.sleep(400)
  expect(looks).toBe(1)
  await Bun.sleep(600)
  expect(looks).toBe(2)
  ask()
  stop()
  await Bun.sleep(1000)
  expect(looks).toBe(2)
})

test('reading changes no file; a command or a tool of a source may', () => {
  expect(['Read', 'grep', 'Glob'].some(mayChangeFiles)).toBe(false)
  expect(['Write', 'Edit', 'Bash', 'mcp__notes__save'].every(mayChangeFiles)).toBe(true)
})

test('a glance reads folders again, but not every note', async () => {
  const { refreshes, looks } = store.state
  await store.glance()
  expect([store.state.refreshes, store.state.looks]).toEqual([refreshes, looks + 1])
})
