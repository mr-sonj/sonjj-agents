import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import type { FilesRequest } from '@craft-agent/shared/sonjj/files/types'
import { Explorer } from '../../../../../../packages/server-core/src/sonjj/files/operations'
import type { WsRpcClient } from '../../../transport/client'
import { RoutedClient } from '../../../transport/routed-client'
import { filesApi } from './api'
import { findInTree, openInTab, openLink } from './open-in-tab'
import { mayBeFolder, namesBelow, tidyPath } from './paths'
import { FilesStore, setShownStore } from './store'

/** A computer with a home folder, the workspace's folder in it, and what it was asked for. */
class Computer {
  readonly home = realpathSync(mkdtempSync(join(tmpdir(), 'open-link-')))
  readonly root = join(this.home, 'notes')
  readonly asked: string[] = []
  isOffline = false
  isOld = false

  constructor(private readonly workspaceId: string) {
    for (const name of ['a.ts', 'work.md', 'work/b.md', 'pic.png', 'page.html', 'sheet.xlsx', 'LICENSE', 'LICENSE.md', 'gone.md', 'Docs/Read.md', `${'Dự án'.normalize('NFD')}/sub/x.md`, '.agents/docs/files.md', 'node_modules/lib/index.ts', 'cmd/app/app']) this.put(name)
    writeFileSync(join(this.root, 'sheet.xlsx'), new Uint8Array([0, 1, 2]))
    writeFileSync(join(this.home, 'outside.md'), '')
  }

  put(name: string) {
    mkdirSync(dirname(join(this.root, name)), { recursive: true })
    writeFileSync(join(this.root, name), 'x')
  }

  client = () => ({
    onConnectionStateChanged: () => () => {},
    getConnectionState: () => ({}),
    on: () => () => {},
    invoke: async (channel: string, ...args: unknown[]) => {
      this.asked.push(channel)
      if (this.isOffline) throw new Error('offline')
      if (channel === RPC_CHANNELS.server.HOME_DIR) {
        if (this.isOld) throw new Error('No handler')
        return this.home
      }
      if (channel !== RPC_CHANNELS.sonjj.FILES) throw new Error(`Unexpected: ${channel}`)
      const [workspaceId, request] = args as [string, FilesRequest]
      if (workspaceId !== this.workspaceId) throw new Error(`Workspace not found: ${workspaceId}`)
      if (request.op === 'root') return { name: basename(this.root), path: this.root, kind: 'folder' }
      return new Explorer(this.root, this.root, async () => {}, () => []).run(request as never)
    },
  }) as unknown as WsRpcClient
}

let here: Computer
let there: Computer
let store: FilesStore
let dialog: object | null
let shown: number
let previews: string[]
const before = { document: globalThis.document, window: globalThis.window }
const follow = (path: string, line?: number) => openLink(path, line, picture => previews.push(picture.filePath))

/** As the app does it: the window knows a workspace by its id here, the server by its own. */
function connect(isRemote: boolean) {
  const local = here.client()
  const routed = new RoutedClient(local, isRemote ? there.client() : local)
  if (isRemote) routed.setWorkspaceMapping('ws-here', 'ws-there')
  Object.assign(globalThis, {
    document: { querySelector: () => dialog },
    window: { electronAPI: {
      sonjjFiles: (...args: unknown[]) => routed.invoke(RPC_CHANNELS.sonjj.FILES, ...args),
      getServerHomeDir: () => routed.invoke(RPC_CHANNELS.server.HOME_DIR),
    } },
  })
  store = new FilesStore(filesApi('ws-here'))
  setShownStore(store, () => { shown++ })
}

beforeEach(() => {
  here = new Computer('ws-here')
  there = new Computer('ws-there')
  dialog = null
  shown = 0
  previews = []
})
afterEach(() => {
  setShownStore(null)
  Object.assign(globalThis, before)
  for (const { home } of [here, there]) rmSync(home, { recursive: true, force: true })
})

describe.each([['here', false], ['on a server', true]] as const)('a workspace %s', (_, isRemote) => {
  let files: Computer
  let root: string
  beforeEach(() => {
    connect(isRemote)
    files = isRemote ? there : here
    root = files.root
  })
  afterEach(() => { if (isRemote) expect(here.asked).toEqual([]) })

  test('a file opens in a tab, at its line', async () => {
    expect(await follow(`${root}/a.ts`, 12)).toBe(true)
    expect(store.state.active?.state).toMatchObject({ path: `${root}/a.ts`, goTo: { line: 12 } })
    expect(await follow('~/notes/work/b.md')).toBe(true)
    expect(store.state.active?.state.path).toBe(`${root}/work/b.md`)
  })

  test('a folder is shown in the tree, not the note with its name', async () => {
    store.setQuery('something')
    expect(await follow(`${root}/work/../.agents/docs/`)).toBe(true)
    expect(store.state).toMatchObject({ revealed: { path: `${root}/.agents/docs`, isMarked: true }, query: '' })
    expect([...store.state.expanded].sort()).toEqual([`${root}/.agents`, `${root}/.agents/docs`])
    expect(await follow(`${root}/work`)).toBe(true)
    // Not the program in there with the same name
    expect(await follow(`${root}/cmd/app`)).toBe(true)
    expect(store.state.revealed?.path).toBe(`${root}/cmd/app`)
    expect(store.state.tabs).toEqual([])
    expect(shown).toBe(3)
  })

  test('a folder is found by the name the disk has for it', async () => {
    const [accented] = readdirSync(root).filter(name => name.normalize('NFC') === 'Dự án'.normalize('NFC'))
    expect(await follow(`${root}/${'Dự án'.normalize('NFC')}/sub`)).toBe(true)
    expect(store.state.expanded).toEqual(new Set([`${root}/${accented}`, `${root}/${accented}/sub`]))
    expect(await follow(`${root}/docs`)).toBe(true)
    expect(store.state.revealed?.path).toBe(`${root}/Docs`)
    expect(await follow(`${root}/docs/read.md`)).toBe(true)
    expect(store.state.active?.state.path).toBe(`${root}/Docs/Read.md`)
  })

  test('the folder stays in the tree once a file in it is open, until the user picks what is shown', async () => {
    await follow(`${root}/.agents/docs`)
    await store.open(`${root}/.agents/docs/files.md`)
    expect(store.state.revealed).toEqual({ path: `${root}/.agents/docs`, isMarked: false })
    store.unreveal()
    expect(store.state.revealed).toBeNull()
  })

  test('nothing else opens for what is not there', async () => {
    // There are "gone.md" and "LICENSE.md"
    expect(await follow(`${root}/gone`)).toBe(false)
    expect(await follow(`${root}/LICENSE`)).toBe(true)
    expect(store.state.active?.state.path).toBe(`${root}/LICENSE`)
    expect(await follow(`${root}/a.ts/b.ts`)).toBe(false)
  })

  test('what the tree leaves out: a file opens, a folder cannot be shown', async () => {
    expect(await follow(`${root}/node_modules/lib/index.ts`)).toBe(true)
    expect(await follow(`${root}/node_modules/lib`)).toBe(false)
    expect(shown).toBe(0)
  })

  test('a picture is previewed', async () => {
    expect(await follow(`${root}/pic.png`)).toBe(true)
    expect(previews).toEqual([`${root}/pic.png`])
  })

  test('a web page is shown in the browser, else left to the menu', async () => {
    const pages: string[] = []
    let runtime = 'electron'
    Object.assign(window.electronAPI, {
      getRuntimeEnvironment: () => runtime,
      isChannelAvailable: () => true,
      browserPane: {
        list: async () => [], create: async () => 'b1', focus: async () => {}, destroy: async () => {},
        navigate: async (_id: string, path: string) => {
          if (path.includes('secret')) throw new Error('refused')
          pages.push(path)
          return { url: path, title: '' }
        },
      },
    })
    expect(await follow('page.html')).toBe(true)
    expect(await follow('/sessions/one/made.html')).toBe(true)
    expect(pages).toEqual([`${root}/page.html`, '/sessions/one/made.html'])
    expect(await follow(`${root}/secret.html`)).toBe(false)
    // As an address it would be looked up on the internet
    expect(await follow('docs/gone.html')).toBe(false)
    expect(pages.length).toBe(2)
    // Another workspace is shown before the file is found
    const going = follow('page.html')
    setShownStore(null)
    expect(await going).toBe(true)
    expect(pages.length).toBe(2)
    setShownStore(store)
    runtime = 'web'
    expect(await follow('page.html')).toBe(false)
  })

  test('the rest is left to the menu', async () => {
    for (const path of [`${files.home}/outside.md`, `${root}/gone.ts`, `${root}/sheet.xlsx`, `${root}/../outside.md`]) expect(await follow(path)).toBe(false)
    dialog = {}
    expect(await follow(`${root}/a.ts`)).toBe(false)
    expect(await findInTree(`${root}/a.ts`)).toBeNull()
  })

  test('a relative path starts from the folder of the chat, else from the top of the tree', async () => {
    expect(await findInTree('b.md', `${root}/work`)).toBe(`${root}/work/b.md`)
    expect(await findInTree('../a.ts', `${root}/work/`)).toBe(`${root}/a.ts`)
    expect(await findInTree('./work/b.md')).toBe(`${root}/work/b.md`)
    expect(await findInTree('b.md')).toBeNull()
    expect(await findInTree('outside.md', files.home)).toBeNull()
  })

  test('from a preview, only text opens in a tab', async () => {
    expect(await openInTab(`${root}/a.ts`)).toBe(true)
    for (const name of ['pic.png', 'work', 'sheet.xlsx', 'gone.ts']) expect(await openInTab(`${root}/${name}`)).toBe(false)
  })

  test('without a connection the menu is left', async () => {
    files.isOffline = true
    expect(await follow(`${root}/a.ts`)).toBe(false)
    expect(await findInTree('a.ts', root)).toBeNull()
  })

  test('a server that does not tell its home folder still opens whole paths', async () => {
    files.isOld = true
    expect(await follow('~/notes/a.ts')).toBe(false)
    expect(await follow(`${root}/a.ts`)).toBe(true)
  })

  test('no workspace with files on screen', async () => {
    setShownStore(null)
    expect(await follow(`${root}/a.ts`)).toBe(false)
  })

  test('a click just before another workspace comes up does nothing in either', async () => {
    const other = new FilesStore(filesApi('ws-here'))
    const following = follow(`${root}/work`)
    setShownStore(other, () => { shown++ })
    expect(await following).toBe(true)
    expect([store.state.revealed, other.state.revealed, shown]).toEqual([null, null, 0])
  })
})

test('a path of this computer is not looked for on the server', async () => {
  connect(true)
  expect(await follow(`${here.root}/a.ts`)).toBe(false)
  expect(here.asked).toEqual([])
})

test('one path for a folder', () => {
  expect(tidyPath('/a/./b/../c/')).toBe('/a/c')
  expect(tidyPath('/a/b/../../c')).toBe('/c')
  expect(tidyPath('/')).toBe('/')
  expect(tidyPath('D:\\')).toBe('D:\\')
  expect(tidyPath('D:\\a\\..\\b')).toBe('D:\\b')
})

test('the names below a folder', () => {
  expect(namesBelow('/a/b/c', '/a')).toEqual(['b', 'c'])
  expect(namesBelow('/a', '/a')).toEqual([])
  expect(namesBelow('/ab/c', '/a')).toBeNull()
  expect(namesBelow('d:\\Notes\\a.md', 'D:\\')).toEqual(['Notes', 'a.md'])
  expect(namesBelow('a/b', '/a')).toBeNull()
})

test('names a folder could have', () => {
  for (const path of ['/a/notes', '/a/.agents', '/a.b/notes']) expect(mayBeFolder(path)).toBe(true)
  for (const path of ['/a/b.ts', 'C:\\a\\b.xlsx']) expect(mayBeFolder(path)).toBe(false)
})

test('on a Windows server', async () => {
  const lists: Record<string, Array<[string, 'file' | 'folder']>> = { 'D:\\': [['Notes', 'folder']], 'D:\\Notes': [['a.md', 'file']] }
  Object.assign(globalThis, { document: { querySelector: () => null } })
  store = new FilesStore((async (op: string, request: { path: string }) => {
    if (op === 'root') return { name: 'D:\\', path: 'D:\\', kind: 'folder' }
    if (op === 'list') return lists[request.path]!.map(([name, kind]) => ({ name, kind, path: '' }))
    return op === 'read' ? { text: 'x', version: '1' } : null
  }) as never)
  setShownStore(store)
  expect(await follow('D:\\Notes')).toBe(true)
  expect(store.state.revealed?.path).toBe('D:\\Notes')
  expect(await follow('D:/Notes/a.md')).toBe(true)
  expect(store.state.active?.state.path).toBe('D:\\Notes\\a.md')
})
