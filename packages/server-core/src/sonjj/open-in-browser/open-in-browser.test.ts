import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'
import { MAX_PART, contentType, showsInBrowser, type OpenInBrowserOperations } from '@craft-agent/shared/sonjj/open-in-browser/types'
import { runOpenInBrowser } from './index'

let base: string
let root: string
let workspace: { id: string; rootPath: string }
let chats: Array<{ workingDirectory?: string }>
let loaded: () => Promise<void>
const sessions = { getSessions: () => chats, waitForSessionsLoaded: () => loaded() }

const put = (path: string, text: string | Uint8Array = 'x') => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
  return path
}
const open = (path: string) => runOpenInBrowser(workspace, sessions, { op: 'pageOpen', path }) as Promise<OpenInBrowserOperations['pageOpen']['result']>
const read = (file: string, folder = '', offset = 0, length = MAX_PART, from = root) =>
  runOpenInBrowser(workspace, sessions, { op: 'pageRead', root: from, file, folder, offset, length }) as Promise<OpenInBrowserOperations['pageRead']['result']>
const text = async (...args: Parameters<typeof read>) => {
  const part = await read(...args)
  return 'bytes' in part ? new TextDecoder().decode(part.bytes) : part
}

const setFolder = (workingDirectory?: string) =>
  put(join(workspace.rootPath, 'config.json'), JSON.stringify({ id: 'w', name: 'w', slug: 'w', defaults: { workingDirectory }, createdAt: 0, updatedAt: 0 }))

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'pages-')))
  root = join(base, 'root')
  mkdirSync(root)
  workspace = { id: 'w', rootPath: join(base, 'ws') }
  chats = []
  loaded = async () => {}
  setFolder(root)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('opening', () => {
  test('a file, and a folder by its index.html', async () => {
    const page = put(join(root, 'mẫu 1/index.html'))
    expect(await open(page)).toEqual({ page: { root, file: 'mẫu 1/index.html' } })
    expect(await open(join(root, 'mẫu 1'))).toEqual({ page: { root, file: 'mẫu 1/index.html' } })
    mkdirSync(join(root, 'empty'))
    expect(await open(join(root, 'empty'))).toMatchObject({ problem: 'no-index' })
    expect(await open(join(root, 'gone.html'))).toMatchObject({ problem: 'missing' })
  })

  test('outside, it says where files may be', async () => {
    expect(await open(put(join(base, 'other/a.html')))).toEqual({ problem: 'outside', folders: [root] })
    expect(await open(join(root, '../other/a.html'))).toMatchObject({ problem: 'outside' })
    expect(await open('a.html')).toMatchObject({ problem: 'outside' })
  })

  test('the folder of a chat, also without one of the workspace', async () => {
    setFolder()
    const page = put(join(base, 'repo/site/a.html'))
    expect(await open(page)).toMatchObject({ problem: 'outside' })
    chats = [{}, { workingDirectory: join(base, 'repo') }, { workingDirectory: join(base, 'repo/site') }]
    expect(await open(page)).toEqual({ page: { root: join(base, 'repo'), file: 'site/a.html' } })
  })

  test('a chat in a folder below takes nothing from a page, one in the home folder gives it nothing', async () => {
    setFolder()
    const page = put(join(base, 'repo/site/a.html'))
    put(join(base, 'repo/common/a.css'), 'style')
    chats = [{ workingDirectory: join(base, 'repo/site') }, { workingDirectory: join(base, 'repo') }]
    expect(await open(page)).toEqual({ page: { root: join(base, 'repo'), file: 'site/a.html' } })
    expect(await text('common/a.css', 'site', 0, 9, join(base, 'repo'))).toBe('style')
    const inHome = join(homedir(), 'no-such-repo')
    chats = [{ workingDirectory: homedir() }, { workingDirectory: inHome }, { workingDirectory: '/' }]
    expect(await open(join(base, 'gone.html'))).toMatchObject({ problem: 'missing' })
    chats = [{ workingDirectory: homedir() }, { workingDirectory: inHome }]
    const outside = await open('relative.html')
    expect('folders' in outside && outside.folders).toEqual([inHome, homedir()])
  })

  test('the folder of a chat while the chats still come from disk', async () => {
    setFolder()
    const page = put(join(base, 'repo/a.html'))
    loaded = async () => { await Bun.sleep(5); chats = [{ workingDirectory: join(base, 'repo') }] }
    expect(await open(page)).toMatchObject({ page: { file: 'a.html' } })
    chats = []
    expect(await text('a.html', '', 0, 9, join(base, 'repo'))).toBe('x')
  })

  test('what a chat made in its own folder, but no other data of the workspace', async () => {
    const page = put(join(workspace.rootPath, 'sessions/one/data/a.html'))
    expect(await open(page)).toEqual({ page: { root: join(workspace.rootPath, 'sessions/one'), file: 'data/a.html' } })
    expect(await open(join(workspace.rootPath, 'config.json'))).toMatchObject({ problem: 'outside' })
    expect(await read('../two/session.jsonl', '', 0, 10, join(workspace.rootPath, 'sessions/one'))).toEqual({ problem: 'outside' })
  })

  test('never a secret, by itself or behind a link', async () => {
    const secret = put(join(root, '.env'))
    symlinkSync(secret, join(root, 'page.html'))
    expect(await open(secret)).toMatchObject({ problem: 'secret' })
    expect(await open(join(root, 'page.html'))).toMatchObject({ problem: 'secret' })
    expect(await read('page.html')).toEqual({ problem: 'secret' })
  })

  test("not the app's own data, when the root holds it", async () => {
    const file = put(join(CONFIG_DIR, `open-in-browser-test-${process.pid}.json`))
    try {
      symlinkSync(CONFIG_DIR, join(root, 'data'))
      expect(await open(join(root, 'data', file.split('/').at(-1)!))).toMatchObject({ problem: 'secret' })
    } finally {
      rmSync(file)
    }
  })

  test("not the app's own data either when the root is in it, but the folder of a chat", async () => {
    const own = join(CONFIG_DIR, 'workspaces', `open-in-browser-test-${process.pid}`)
    const names = ['config.json', 'sessions/one/a.html', 'sessions/two/session.jsonl', 'projects/site/a.html']
    try {
      for (const name of names) put(join(own, name))
      const at = async (from: string, name: string) => {
        chats = [{ workingDirectory: from }]
        return text(name, '', 0, 9, from)
      }
      for (const name of names) expect(await at(own, name)).toEqual({ problem: 'secret' })
      expect(await at(join(own, 'sessions'), 'two/session.jsonl')).toEqual({ problem: 'secret' })
      expect(await at(join(own, 'sessions/one'), 'a.html')).toBe('x')
      expect(await at(join(own, 'projects/site'), 'a.html')).toBe('x')
    } finally {
      rmSync(own, { recursive: true, force: true })
    }
  })

  test('not other chats, when the root holds those of the workspace', async () => {
    put(join(workspace.rootPath, 'sessions/two/session.jsonl'))
    setFolder(base)
    expect(await read('ws/sessions/two/session.jsonl', '', 0, 9, base)).toEqual({ problem: 'secret' })
  })
})

describe('reading', () => {
  test('from the root, else from the folder of the page up', async () => {
    put(join(root, 'app/dist/assets/a.js'), 'build')
    put(join(root, 'app/b.js'), 'above')
    put(join(root, 'c.js'), 'root')
    put(join(root, 'app/dist/c.js'), 'not this')
    expect(await text('assets/a.js', 'app/dist')).toBe('build')
    expect(await text('b.js', 'app/dist')).toBe('above')
    expect(await text('c.js', 'app/dist')).toBe('root')
    expect(await read('d.js', 'app/dist')).toEqual({ problem: 'missing' })
  })

  test('nothing above the root', async () => {
    put(join(base, 'up.txt'))
    expect(await read('../up.txt')).toEqual({ problem: 'outside' })
    expect(await read('a.txt', '../..')).toEqual({ problem: 'outside' })
    expect(await read('up.txt', '', 0, 9, base)).toEqual({ problem: 'outside' })
  })

  test('in parts', async () => {
    put(join(root, 'a.txt'), '0123456789')
    expect(await text('a.txt', '', 3, 4)).toBe('3456')
    expect(await text('a.txt', '', 8, 4)).toBe('89')
    expect(await text('a.txt', '', 20, 4)).toBe('')
    put(join(root, 'big.bin'), new Uint8Array(MAX_PART + 1))
    const part = await read('big.bin', '', 0, MAX_PART * 2)
    expect(part).toMatchObject({ size: MAX_PART + 1 })
    expect('bytes' in part && part.bytes.length).toBe(MAX_PART)
  })

  test('from a folder with another chat in one below, whatever its name', async () => {
    put(join(base, 'repo/a.txt'), 'here')
    chats = [{ workingDirectory: join(base, 'repo') }, { workingDirectory: join(base, 'repo/x') }]
    expect(await text('a.txt', '', 0, 9, join(base, 'repo'))).toBe('here')
    chats = []
    expect(await read('a.txt', '', 0, 9, join(base, 'repo'))).toEqual({ problem: 'outside' })
  })

  test.skipIf(process.platform === 'win32')('a pipe is not waited for', async () => {
    execFileSync('mkfifo', [join(root, 'pipe')])
    expect(await Promise.race([read('pipe'), Bun.sleep(1000)])).toEqual({ problem: 'missing' })
  })

  test('a folder with a page says so', async () => {
    put(join(root, 'docs/index.html'))
    mkdirSync(join(root, 'empty'))
    expect(await read('docs')).toEqual({ isFolder: true })
    expect(await read('empty')).toEqual({ problem: 'no-index' })
  })
})

test('types', () => {
  expect(contentType('a/B.HTML')).toBe('text/html; charset=utf-8')
  expect(contentType('a.woff2')).toBe('font/woff2')
  expect(contentType('a.docx')).toBeNull()
  expect(contentType('constructor')).toBeNull()
  expect(['a.html', 'a.pdf', 'a.mp4', 'a.css', 'a.md', 'a.docx'].map(showsInBrowser)).toEqual([true, true, true, false, false, false])
})
