import { afterAll, beforeEach, expect, mock, test } from 'bun:test'
import { canOpenInBrowser, openInBrowser } from './index'

let open: Array<{ id: string; url: string; agentControlActive: boolean }>
let made = 0
const navigate = mock(async (id: string, path: string) => {
  if (path.includes('bad')) throw new Error('No such file')
  const url = `sonjj-file://ab${path}`
  open.find(item => item.id === id)!.url = url
  if (path.includes('endless')) throw new Error(`Navigation to "${url}" timed out after 30s`)
  if (path.includes('slow')) await Bun.sleep(60)
  return { url, title: '' }
})
const destroy = mock(async (id: string) => { open = open.filter(item => item.id !== id) })
const focus = mock(async () => {})
let runtime = 'electron'
let hasChannel = true
const before = globalThis.window
afterAll(() => { globalThis.window = before })

beforeEach(() => {
  open = []
  focus.mockClear()
  runtime = 'electron'
  hasChannel = true
  globalThis.window = { electronAPI: {
    getRuntimeEnvironment: () => runtime,
    isChannelAvailable: () => hasChannel,
    browserPane: {
      list: async () => open, navigate, destroy, focus,
      create: async () => { const id = `b${++made}`; open.push({ id, url: 'about:blank', agentControlActive: false }); return id },
    },
  } } as never
})

test('the same file uses its window again, until that shows something else', async () => {
  await openInBrowser('/a.html', 'w')
  await openInBrowser('/a.html', 'w')
  expect(open.length).toBe(1)
  open[0]!.url += '#part'
  await openInBrowser('/a.html', 'w')
  expect(open.length).toBe(1)
  open[0]!.url = 'https://a.b'
  await openInBrowser('/a.html', 'w')
  expect(open.length).toBe(2)
  await openInBrowser('/a.html', 'other')
  expect(open.length).toBe(3)
})

test('a window an agent works in is left alone', async () => {
  await openInBrowser('/c.html', 'w')
  open[0]!.agentControlActive = true
  await openInBrowser('/c.html', 'w')
  expect(open.length).toBe(2)
})

test('no empty window stays when the file cannot be shown', async () => {
  expect(openInBrowser('/bad.html', 'w')).rejects.toThrow('No such file')
  await Bun.sleep(0)
  expect(open).toEqual([])
})

test('a double click opens one window', async () => {
  await Promise.all([openInBrowser('/double.html', 'w'), openInBrowser('/double.html', 'w')])
  expect(open.length).toBe(1)
})

test('a page is on the screen while it still loads', async () => {
  const opening = openInBrowser('/slow.html', 'w', 10)
  await Bun.sleep(30)
  expect(focus).toHaveBeenCalledTimes(1)
  await opening
  expect(focus).toHaveBeenCalledTimes(1)
})

test('a page that never finishes loading, or goes on to another, stays', async () => {
  await openInBrowser('/endless.html', 'w')
  expect(open.length).toBe(1)
  expect(focus).toHaveBeenCalledTimes(1)
  await openInBrowser('/endless.html', 'w')
  expect(open.length).toBe(1)
})

test('not in the Web UI', () => {
  expect(canOpenInBrowser('/a.html')).toBe(true)
  runtime = 'web'
  expect(canOpenInBrowser('/a.html')).toBe(false)
})

test('not in an app whose server has no browser', () => {
  expect(canOpenInBrowser('/a.html')).toBe(true)
  hasChannel = false
  expect(canOpenInBrowser('/a.html')).toBe(false)
})
