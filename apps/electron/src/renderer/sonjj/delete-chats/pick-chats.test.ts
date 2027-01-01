import { describe, expect, it } from 'bun:test'
import type { SessionMeta } from '@/atoms/sessions'
import { deleteEach } from './delete-each'
import { ARCHIVED, filterChats, pickable, runningChats, splitChats, type Age } from './pick-chats'

const now = new Date(2026, 11, 28, 10).getTime()
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime()
const chat = (id: string, fields: Partial<SessionMeta> = {}) => ({ id, workspaceId: 'w', lastMessageAt: at(28, 9), ...fields }) as SessionMeta
const mapOf = (chats: SessionMeta[]) => new Map(chats.map(c => [c.id, c]))
const ids = (chats: SessionMeta[]) => chats.map(c => c.id)

describe('filterChats', () => {
  it('picks by status, with archived chats on their own', () => {
    const chats = [chat('none'), chat('todo', { sessionStatus: 'todo' }), chat('old-todo', { sessionStatus: 'todo', isArchived: true })]
    expect(ids(filterChats(chats, new Set(['todo']), 'any', now))).toEqual(['todo'])
    expect(ids(filterChats(chats, new Set(['']), 'any', now))).toEqual(['none'])
    expect(ids(filterChats(chats, new Set([ARCHIVED]), 'any', now))).toEqual(['old-todo'])
    expect(filterChats(chats, new Set(), 'any', now)).toEqual([])
  })

  it('picks by calendar day', () => {
    const chats = [
      chat('today', { lastMessageAt: at(28, 0) }),
      chat('yesterday', { lastMessageAt: at(27, 23) }),
      chat('week', { lastMessageAt: at(20) }),
      chat('never-used', { lastMessageAt: undefined, createdAt: new Date(2026, 5, 1).getTime() }),
    ]
    const picked = (age: Age) => ids(filterChats(chats, new Set(['']), age, now))
    expect(picked('today')).toEqual(['today'])
    expect(picked('yesterday')).toEqual(['yesterday'])
    expect(picked('beforeToday')).toEqual(['yesterday', 'week', 'never-used'])
    expect(picked('week')).toEqual(['week', 'never-used'])
    expect(picked('month')).toEqual(['never-used'])
    expect(picked('quarter')).toEqual(['never-used'])
  })
})

it('does not offer quiet runs of automations, unless they have a status or are archived', () => {
  const chats = [chat('mine'), chat('run'), chat('done', { sessionStatus: 'done' }), chat('old', { isArchived: true })]
  expect(ids(pickable(chats, new Set(['run', 'done', 'old'])))).toEqual(['mine', 'done', 'old'])
})

it('keeps running chats always, and flagged ones unless asked', () => {
  const chats = [chat('a'), chat('flag', { isFlagged: true }), chat('run', { isProcessing: true, isFlagged: true })]
  const atWork = runningChats(mapOf(chats))
  expect(ids(splitChats(chats, false, atWork).doomed)).toEqual(['a'])
  const all = splitChats(chats, true, atWork)
  expect(ids(all.doomed)).toEqual(['a', 'flag'])
  expect([all.flagged, all.running]).toEqual([1, 1])
})

it('counts a chat as running while a chat under it runs', () => {
  const task = chat('task', { sessionStatus: 'in-progress', taskSlug: 'ship-it' })
  const step = chat('step', { parentSessionId: 'task' })
  const deep = chat('deep', { parentSessionId: 'step', isProcessing: true })
  const other = chat('other', { parentSessionId: 'gone' })
  const atWork = runningChats(mapOf([task, step, deep, other]))
  expect([...atWork].sort()).toEqual(['deep', 'step', 'task'])
  // The running step need not be among the chats to delete
  expect(splitChats([task, other], true, atWork)).toMatchObject({ doomed: [other], running: 1 })
})

it('keeps a chat that starts running while the others are deleted', async () => {
  let chats = mapOf([chat('a'), chat('b'), chat('c'), chat('d')])
  const gone: string[] = []
  const result = await deleteEach(['a', 'b', 'c', 'd'], {
    chats: () => chats,
    onProgress: () => {},
    onDelete: async id => {
      if (id === 'c') throw new Error('offline')
      gone.push(id)
      chats = new Map(chats).set('b', chat('b', { isProcessing: true }))
    },
  })
  expect(gone).toEqual(['a', 'd'])
  expect(result).toEqual({ deleted: 2, failed: 1, kept: 1 })
})
