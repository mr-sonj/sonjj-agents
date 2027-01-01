import { expect, it } from 'bun:test'
import { countsAsUnread, placeRuns, type RunChat } from './index'

const place = (chats: RunChat[], waiting: string[] = []) => placeRuns(chats, id => waiting.includes(id))
const run = (id: string, more: Partial<RunChat> = {}): RunChat => ({ id, triggeredBy: { automationName: 'Report' }, ...more })

it('leaves the chats of the user alone', () => {
  const places = place([{ id: 'mine', lastMessageRole: 'plan' }], ['mine'])
  expect([...places.runs, ...places.quiet, ...places.attention]).toEqual([])
})
it('keeps a run that went well quiet, read or not', () => {
  const chat = run('a', { lastMessageRole: 'assistant', hasUnread: true })
  const places = place([chat])
  expect(places.quiet.has('a')).toBe(true)
  expect(countsAsUnread(chat, places)).toBe(false)
})
it.each([
  ['failed', run('a', { triggeredBy: { failed: true } }), []],
  ['waits for its plan', run('a', { lastMessageRole: 'plan' }), []],
  ['waits for permission', run('a'), ['a']],
] as const)('shows a run that %s', (_, chat, waiting) => {
  const places = place([chat], [...waiting])
  expect(places.quiet.has('a')).toBe(false)
  expect([...places.attention]).toEqual(['a'])
  expect(countsAsUnread(chat, places)).toBe(true)
})
it('treats an adopted run as a chat of the user, still listed in Runs', () => {
  const places = place([run('a', { triggeredBy: { adopted: true, failed: true } })])
  expect(places.runs.has('a')).toBe(true)
  expect(places.quiet.size + places.attention.size).toBe(0)
})
it('files a nested chat with its run', () => {
  expect([...place([run('a'), { id: 'b', parentSessionId: 'a' }]).quiet].sort()).toEqual(['a', 'b'])
  const places = place([run('a'), { id: 'b', parentSessionId: 'a' }], ['b'])
  expect(places.quiet.size).toBe(0)
  expect([...places.attention]).toEqual(['b'])
})
it('goes by the root: a run under a chat of the user stays there', () => {
  expect(place([{ id: 'mine' }, run('a', { parentSessionId: 'mine' })]).runs.size).toBe(0)
})
it('survives parents in a loop', () => {
  expect(() => place([run('a', { parentSessionId: 'b' }), run('b', { parentSessionId: 'a' })])).not.toThrow()
})
