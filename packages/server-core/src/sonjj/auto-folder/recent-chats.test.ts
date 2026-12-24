import { describe, expect, it } from 'bun:test'
import { recentChats, recentFolders, type ChatRecord } from './index'

const NOW = 1_000_000_000_000
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const chat = (title: string | undefined, workingDirectory: string | undefined, age: number): ChatRecord => ({ title, workingDirectory, lastActivityAt: NOW - age })

describe('recentChats', () => {
  it('gives the newest first, at most 20, titles cut at 80 characters', () => {
    const chats = Array.from({ length: 25 }, (_, i) => chat(i === 0 ? 'x'.repeat(100) : `chat ${i}`, '/w/acme', i * MINUTE))
    const recent = recentChats([...chats].reverse(), '/w', NOW)
    expect(recent).toHaveLength(20)
    expect(recent[0]!.title).toBe(`${'x'.repeat(80)}…`)
    expect(recent.at(-1)!.title).toBe('chat 19')
  })

  it('leaves out chats without a title or outside the root, keeps those at the root as (root)', () => {
    const recent = recentChats([
      chat(undefined, '/w/acme', 1), chat('  ', '/w/acme', 2), chat('elsewhere', '/other', 3), chat('nowhere', undefined, 4),
      chat('general', '/w/', 5), chat('prices\nof  May', '/w/sites/acme', 6),
    ], '/w', NOW)
    expect(recent.map(({ title, folder }) => [title, folder])).toEqual([['general', '(root)'], ['prices of May', 'sites/acme']])
  })

  it('writes the age as minutes, hours or days', () => {
    const ages = [5 * MINUTE, 3 * HOUR, 50 * HOUR, -MINUTE].map(age => recentChats([chat('a', '/w/a', age)], '/w', NOW)[0]!.ago)
    expect(ages).toEqual(['5m', '3h', '2d', '0m'])
  })
})

describe('recentFolders', () => {
  it('gives three distinct usable folders, newest first, never the root, titled or not', () => {
    const chats = [
      chat('e', '/w/five', 7), chat(undefined, '/w/one', 1), chat('root', '/w', 2), chat('again', '/w/one/', 3),
      chat('gone', '/w/gone', 4), chat('b', '/w/two', 5), chat('out', '/other', 5.5), chat('c', '/w/three', 6),
    ]
    expect(recentFolders(chats, '/w', path => path !== '/w/gone')).toEqual(['/w/one', '/w/two', '/w/three'])
  })
})
