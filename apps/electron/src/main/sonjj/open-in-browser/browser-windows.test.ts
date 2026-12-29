/** What the browser windows do with pages of files. Apart from Craft's own test, which has failures of its own. */

import { beforeEach, describe, expect, mock, test } from 'bun:test'

mock.module('electron', () => ({
  app: { getPath: () => '/tmp' }, ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
  BrowserWindow: class {}, BrowserView: class {}, nativeTheme: {}, screen: {}, session: {}, shell: {}, Menu: {}, dialog: {}, protocol: {}, nativeImage: {},
}))
const silent = { info() {}, error() {}, warn() {}, debug() {} }
mock.module('../../logger', () => ({ default: silent, mainLog: silent, sessionLog: silent, handlerLog: silent, windowLog: silent, agentLog: silent, searchLog: silent, isDebugMode: false, getLogFilePath: () => '' }))

type Handler = (event: unknown, id: string, url: string) => Promise<void>
const handlers = new Map<string, Handler>()
const { BrowserPaneManager, isSignInPopupUrl } = await import('../../browser-pane-manager')

let manager: any
let isClosed: boolean
let loaded: string[]
let found: (url: string) => void
let failed: (error: Error) => void
let told: string[]

beforeEach(() => {
  isClosed = false
  loaded = []
  told = []
  manager = new BrowserPaneManager()
  manager.setFilePages({
    address: (typed: string) => typed.startsWith('/') ? new Promise<string>((resolve, reject) => { found = resolve; failed = reject }) : Promise.resolve(typed),
    tell: (_window: unknown, error: Error) => error.message === 'No such file' && told.push(error.message) > 0,
  })
  const view = { webContents: { isDestroyed: () => false, send() {}, loadURL: async (url: string) => { loaded.push(url) } } }
  manager.instances.set('w', { id: 'w', workspaceId: 'ws', window: { isDestroyed: () => isClosed }, pageView: view, toolbarView: view, currentUrl: '', title: '', consoleLogs: [], networkLogs: [], logOrigin: null, pendingNavigation: null, logScopeStartedAt: 0 })
})

const outcome = (going: Promise<unknown>) => going.then(() => 'opened', (error: Error) => error.message)

describe('a file that takes long to find', () => {
  test('is shown', async () => {
    const going = outcome(manager.navigate('w', '/a.html'))
    found('sonjj-file://ab12/a.html')
    expect(await going).toBe('opened')
    expect(loaded).toEqual(['sonjj-file://ab12/a.html'])
  })

  test('does not replace a page opened after it', async () => {
    const first = outcome(manager.navigate('w', '/a.html'))
    await manager.navigate('w', 'https://example.com')
    found('sonjj-file://ab12/a.html')
    expect(await first).toContain('ERR_ABORTED (')
    const second = outcome(manager.navigate('w', '/b.html'))
    await manager.navigate('w', 'https://example.com')
    failed(new Error('No such file'))
    expect(await second).toContain('ERR_ABORTED (')
    expect(loaded).toEqual(['https://example.com', 'https://example.com'])
  })

  test('says so when the window was closed meanwhile', async () => {
    const going = outcome(manager.navigate('w', '/a.html'))
    isClosed = true
    found('sonjj-file://ab12/a.html')
    expect(await going).toContain('closed')
    expect(loaded).toEqual([])
  })
})

test('a path typed in the address bar that leads nowhere is explained', async () => {
  manager.registerToolbarIpc()
  const typed = [...handlers].find(([channel]) => /navigate$/.test(channel))![1]
  const going = outcome(typed(null, 'w', '/typo.html'))
  failed(new Error('No such file'))
  expect(await going).toBe('opened')
  expect(told).toEqual(['No such file'])
})

test('each mockup has its own console', () => {
  const window = manager.instances.get('w')
  manager.scopeLogsToCommittedPage(window, 'sonjj-file://ab12/a.html')
  window.consoleLogs.push('error of a')
  manager.scopeLogsToCommittedPage(window, 'sonjj-file://ab12/other.html')
  expect(window.consoleLogs.length).toBe(1)
  manager.scopeLogsToCommittedPage(window, 'sonjj-file://cd34/b.html')
  expect(window.consoleLogs).toEqual([])
})

test('a page in a folder named auth is no sign-in', () => {
  expect(isSignInPopupUrl('sonjj-file://ab12/auth/register.html')).toBe(false)
  expect(isSignInPopupUrl('https://app.example.com/login')).toBe(true)
})
