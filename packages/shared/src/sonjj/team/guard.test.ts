import { afterEach, expect, test } from 'bun:test'
import { checkSharedFile, setWriteGuard } from './guard'

const allow = { type: 'allow' as const }
const write = (file_path: string, toolName = 'Write') => ({ toolName, input: { file_path }, workingDirectory: '/work' })
afterEach(() => setWriteGuard(null))

test('nothing is asked until folders are shared', async () => expect(await checkSharedFile(allow, write('/work/a.md'))).toBe(allow))

test('a busy file is refused, with the reason, wherever the path starts', async () => {
  setWriteGuard(async path => path === '/work/a.md' ? 'Lan is changing it' : null)
  expect(await checkSharedFile(allow, write('a.md'))).toEqual({ type: 'block', reason: 'Lan is changing it' })
  expect(await checkSharedFile(allow, write('/work/b.md'))).toBe(allow)
  expect(await checkSharedFile(allow, write('/work/a.md', 'Read'))).toBe(allow)
})

test('what was refused stays refused, and trouble with sharing refuses nothing', async () => {
  setWriteGuard(async () => { throw new Error('down') })
  const block = { type: 'block' as const, reason: 'mode' }
  expect(await checkSharedFile(block, write('/work/a.md'))).toBe(block)
  expect(await checkSharedFile(allow, write('/work/a.md'))).toBe(allow)
})
