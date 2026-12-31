import { describe, expect, test } from 'bun:test'
import type { Person, SharedFolder } from '@craft-agent/shared/sonjj/team/types'
import { currentShares, hasShares, newsOf, overNow, serverHost, shareOf, shareWith, standingOf } from './api'

const lan: Person = { device: 'A', name: 'Lan', connected: true, missing: 0 }
const share = (change: Partial<SharedFolder> = {}): SharedFolder => ({ id: '1', path: '/w/Tài liệu'.normalize('NFD'), name: 'Tài liệu', role: 'owner', outside: false, people: [lan], conflicts: [], ...change })

test('a folder is found whatever way its accents are stored', () => {
  expect(shareOf([share()], '/w/Tài liệu'.normalize('NFC'))?.id).toBe('1')
  expect(shareWith([share()], '/w/Tài liệu/a.md'.normalize('NFC'))?.id).toBe('1')
  expect(shareWith([share()], '/w/Tài liệu 2/a.md')).toBeNull()
  expect(shareOf([share({ role: 'guest', state: 'revoked' })], '/w/Tài liệu')).toBeNull()
  expect(shareOf(null, '/w')).toBeNull()
})

describe('what is said about a share', () => {
  test('for its owner', () => {
    expect(standingOf(share({ people: [] }))).toBe('alone')
    expect(standingOf(share())).toBe('synced')
    expect(standingOf(share({ people: [{ ...lan, missing: 3 }] }))).toBe('syncing')
    expect(standingOf(share({ people: [{ ...lan, connected: false, missing: 3 }] }))).toBe('offline')
  })
  test('trouble comes first', () => expect(standingOf(share({ problem: 'disk full' }))).toBe('problem'))
  test('conflicts come first', () => expect(standingOf(share({ conflicts: [{ original: 'a', copy: 'b' }], people: [] }))).toBe('conflicts'))
  test('for a guest', () => expect(standingOf(share({ role: 'guest', state: 'offline', people: [] }))).toBe('offline'))
})

test('the list has no shares that are over, and trouble on top', () => {
  const list = [share({ id: 'b', name: 'B' }), share({ id: 'a', name: 'A' }), share({ id: 'over', role: 'guest', state: 'revoked' }), share({ id: 'z', name: 'Z', problem: 'disk full' })]
  expect(currentShares(list).map(item => item.id)).toEqual(['z', 'a', 'b'])
  expect(list[0]!.id).toBe('b')
})

test('news: somebody came in', () => {
  expect(newsOf([share({ people: [] })], [share()])).toMatchObject([{ name: 'Lan' }])
  expect(newsOf([share()], [share()])).toEqual([])
  // The first look after the app starts is no news
  expect(newsOf([], [share()])).toEqual([])
})

test('access that is over is told once, and only when it is known where the copy is', () => {
  const kept = new Map<string, string>()
  globalThis.localStorage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } as Storage
  const over = share({ role: 'guest', state: 'revoked', people: [] })
  expect(overNow([over])).toEqual([])
  expect(overNow([{ ...over, copy: 'trash' }])).toHaveLength(1)
  expect(overNow([{ ...over, copy: 'trash' }])).toEqual([])
})

test('a folder opened through a link is the shared one', () => {
  const linked = share({ path: '/home/me/app', real: '/Volumes/disk/app' })
  for (const path of ['/home/me/app', '/Volumes/disk/app']) {
    expect(shareOf([linked], path)?.id).toBe('1')
    expect(shareWith([linked], `${path}/a.md`)?.id).toBe('1')
  }
  expect([hasShares([linked], '/home/me'), hasShares([linked], '/home/me/app/sub'), hasShares([linked], '/home/me/other')]).toEqual([true, true, false])
})

test('which computer shares: the server of the workspace, or this one', () => {
  const at = (environment: string, href = 'file:///app/index.html') => {
    globalThis.window = { electronAPI: { getRuntimeEnvironment: () => environment }, location: { href } } as never
  }
  const before = globalThis.window
  try {
    at('electron')
    expect([serverHost(), serverHost('ws://server.local:9100'), serverHost('wss://[::1]:9100')]).toEqual([undefined, 'server.local', '::1'])
    at('web', 'https://agents.example.com/')
    expect(serverHost()).toBe('agents.example.com')
  } finally {
    globalThis.window = before
  }
})
