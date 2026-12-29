import { beforeEach, describe, expect, test } from 'bun:test'
import type { OpenInBrowserOperations } from '@craft-agent/shared/sonjj/open-in-browser/types'
import { filePathOf, isFromSamePage, isSameSite, pageAddress, rangeOf, siteId, splitSuffix } from './address'
import { CannotShow, FilePages, type AskWorkspace } from './file-pages'
import { HiddenOrigins } from './hidden-origins'
import { atMost } from './limit'
import { ServerReads } from './server-reads'

const SECRET = new Uint8Array(32).fill(7)
let files: Map<string, { bytes: Uint8Array; version: string }>
let asked: Array<{ workspaceId: string; op: string; path?: string; offset?: number; length?: number }>
let problem: OpenInBrowserOperations['pageOpen']['result'] | null
let isRemote: boolean
let pages: FilePages

const put = (name: string, text: string | Uint8Array, version = '1') =>
  files.set(name, { bytes: typeof text === 'string' ? new TextEncoder().encode(text) : text, version })

const ask = (async (workspaceId, op, request) => {
  if (op === 'pageOpen') {
    const { path } = request as { path: string }
    asked.push({ workspaceId, op, path })
    if (problem) return problem
    const file = path.replace('/root/', '')
    return files.has(file) ? { page: { root: '/root', file } } : { problem: 'missing', folders: [] }
  }
  const { file, offset, length } = request as OpenInBrowserOperations['pageRead']['request']
  asked.push({ workspaceId, op, path: file, offset, length })
  const found = files.get(file)
  if (!found) return files.has(`${file}/index.html`) ? { isFolder: true } : { problem: 'missing' }
  return { file, size: found.bytes.length, version: found.version, bytes: found.bytes.slice(offset, offset + length) }
}) as AskWorkspace

beforeEach(() => {
  files = new Map()
  asked = []
  problem = null
  isRemote = true
  pages = new FilePages({ find: id => id === 'here' || id === 'there' ? { id: 'here', isRemote } : null, ask }, () => SECRET)
})
const get = (url: string, headers: Record<string, string> = {}) => pages.respond(new Request(url, { headers }))

describe('addresses', () => {
  test('what is a path', () => {
    expect(filePathOf('/a b/c.html')?.path).toBe('/a b/c.html')
    expect(filePathOf('~/c.html')?.path).toBe('~/c.html')
    expect(filePathOf('C:\\a\\c.html')?.path).toBe('C:\\a\\c.html')
    expect(filePathOf('\\\\pc\\a\\c.html')?.path).toBe('\\\\pc\\a\\c.html')
    expect(filePathOf('file:///a%20b/c.html?x=1#y')).toEqual({ path: '/a b/c.html', suffix: '?x=1#y', isFileUrl: true })
    expect(filePathOf('file:///C:/a/c.html')?.path).toBe('C:/a/c.html')
    for (const typed of ['example.com/a', 'https://a.b/c', 'about:blank', '//a.b/c', 'some words', 'localhost:3000']) expect(filePathOf(typed)).toBeNull()
    expect(splitSuffix('/a.html?b=1#c')).toEqual({ path: '/a.html', suffix: '?b=1#c' })
  })

  test('names with signs that mean something in an address', async () => {
    const name = 'mẫu 1/50% #2?.html'
    put(name, 'hi')
    const address = await pages.address(`/root/${name}`, 'here')
    expect(new URL(address).hash + new URL(address).search).toBe('')
    expect(await (await get(address)).text()).toBe('hi')
  })

  test('the same every time, another for another folder or computer', () => {
    const site = { workspaceId: 'w', root: '/r', folder: 'a' }
    expect(siteId(SECRET, site)).toBe(siteId(SECRET, { ...site }))
    expect(siteId(SECRET, site)).not.toBe(siteId(SECRET, { ...site, folder: 'b' }))
    expect(siteId(SECRET, site)).not.toBe(siteId(new Uint8Array(32), site))
  })

  test('the workspace is known by the id its server has for it', async () => {
    put('a.html', 'x')
    expect(await pages.address('/root/a.html', 'there')).toBe(await pages.address('file:///root/a.html', 'here'))
    expect(asked.every(({ workspaceId }) => workspaceId === 'here')).toBe(true)
  })

  test('other addresses stay, without a question', async () => {
    expect(await pages.address('https://a.b', 'here')).toBe('https://a.b')
    expect(await pages.address('file:///a.html', null)).toBe('file:///a.html')
    expect(asked).toEqual([])
  })

  test('?query#part after a path', async () => {
    put('a.html', 'x')
    expect(await pages.address('/root/a.html?tab=2#end', 'here')).toEndWith('/a.html?tab=2#end')
  })

  test('refused with what to do instead', async () => {
    problem = { problem: 'outside', folders: ['/root'] }
    expect(pages.address('/x/a.html', 'here')).rejects.toThrow('/root')
    expect(pages.address('file:///x/a.html', 'here')).rejects.toThrow('not in one')
    isRemote = false
    expect(await pages.address('file:///x/a.html', 'here')).toBe('file:///x/a.html')
    problem = { problem: 'secret', folders: [] }
    expect(pages.address('file:///root/.env', 'here')).rejects.toThrow('secrets')
    problem = null
    put('a.docx', 'x')
    expect(pages.address('/root/a.docx', 'here')).rejects.toThrow('cannot show')
  })

  test('what the browser can show by itself of this computer', async () => {
    put('a.py', 'x')
    expect(pages.address('file:///root/a.py', 'here')).rejects.toThrow('cannot show')
    isRemote = false
    expect(await pages.address('file:///root/a.py', 'here')).toBe('file:///root/a.py')
    expect(pages.address('/root/a.py', 'here')).rejects.toThrow('cannot show')
    problem = { problem: 'no-index', folders: [] }
    expect(await pages.address('file:///root/dist/', 'here')).toBe('file:///root/dist/')
    expect(pages.address('/root/dist', 'here')).rejects.toThrow('no index.html')
  })

  test('the user is told why nothing opened', async () => {
    const told: string[] = []
    const pages = new FilePages({ find: id => ({ id, isRemote }), ask }, () => SECRET, (_window, text) => told.push(text))
    const window = { isDestroyed: () => false } as never
    const error = await pages.address('/root/typo.html', 'here').catch((error: unknown) => error)
    expect(error).toBeInstanceOf(CannotShow)
    expect(pages.tell(window, error)).toBe(true)
    expect(told).toEqual(['No such file on the server this workspace is on: /root/typo.html'])
    expect(pages.tell(window, new Error('ERR_ABORTED'))).toBe(false)
    expect(pages.tell({ isDestroyed: () => true } as never, error)).toBe(true)
    expect(told.length).toBe(1)
  })
})

test('a page with many files does not ask for all at once', async () => {
  const inTurn = atMost(2)
  let running = 0
  let most = 0
  const job = (i: number) => inTurn(async () => {
    most = Math.max(most, ++running)
    await Bun.sleep(1)
    running--
    if (i === 1) throw new Error('lost')
    return i
  })
  const done = await Promise.allSettled([0, 1, 2, 3, 4].map(job))
  expect(done.map(({ status }) => status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled'])
  expect(most).toBe(2)
})

describe('a server', () => {
  const servers = { a: { url: 'ws://a', token: '', remoteWorkspaceId: 'a' }, b: { url: 'ws://b', token: '', remoteWorkspaceId: 'b' } }
  const setUp = (invoke: (server: string, name: unknown) => Promise<unknown>, patience: number) => {
    const discarded: string[] = []
    const reads = new ServerReads({
      get: async (id: string) => client(id),
      discard: id => { discarded.push(id); clients.delete(id) },
    }, patience)
    const clients = new Map<string, ReturnType<typeof make>>()
    const make = (id: string) => ({ getConnectionState: () => ({ status: 'connected' }), destroy() {}, invoke: (_channel: string, _workspace: unknown, name: unknown) => invoke(id, name) })
    const client = (id: string) => clients.get(id) ?? clients.set(id, make(id)).get(id)!
    return { reads, discarded }
  }

  test('one that does not answer holds up no other', async () => {
    const { reads, discarded } = setUp((id, name) => id === 'a' ? new Promise(() => {}) : Promise.resolve(name), 100)
    const lost = Array.from({ length: 6 }, () => reads.ask('a', servers.a, 'x').catch((error: Error) => error.message))
    expect(await Promise.race([reads.ask('b', servers.b, 'page'), Bun.sleep(50)])).toBe('page')
    expect(await lost[0]).toContain('does not answer')
    expect(discarded).toContain('a')
  })

  test('a slow connection is not lost while answers arrive', async () => {
    let line = Promise.resolve()
    const { reads, discarded } = setUp((_id, name) => line = line.then(() => Bun.sleep(60)).then(() => name as never), 150)
    expect(await Promise.all([1, 2, 3, 4].map(name => reads.ask('a', servers.a, name)))).toEqual([1, 2, 3, 4])
    expect(discarded).toEqual([])
  })

  test('an older one', async () => {
    const { reads } = setUp(async () => { throw new Error('Unknown file operation: pageRead') }, 100)
    expect(reads.ask('a', servers.a, 'x')).rejects.toThrow('older version')
  })
})

describe('what other servers hear of a page', () => {
  const origin = 'sonjj-file://ab12'
  test('not its address, and what they allow still works', () => {
    const origins = new HiddenOrigins()
    expect(origins.hide(1, { Origin: origin, Accept: '*/*' })).toEqual({ Origin: 'null', Accept: '*/*' })
    expect(origins.putBack(1, { 'Access-Control-Allow-Origin': ['null'], Vary: ['Origin'] })).toEqual({ 'Access-Control-Allow-Origin': [origin], Vary: ['Origin'] })
    expect(origins.putBack(1, { 'Access-Control-Allow-Origin': ['null'] })).toBeNull()
    origins.hide(2, { origin })
    expect(origins.putBack(2, { 'access-control-allow-origin': ['*'] })).toBeNull()
  })
  test('other pages stay as they are', () => {
    const origins = new HiddenOrigins()
    expect(origins.hide(1, { Origin: 'https://a.b' })).toBeNull()
    expect(origins.hide(1, {})).toBeNull()
    expect(origins.putBack(1, { 'Access-Control-Allow-Origin': ['null'] })).toBeNull()
  })
})

describe('who may ask', () => {
  const page = pageAddress('ab12', 'a.js')
  const from = (origin: string | undefined, resourceType = 'script') => isFromSamePage({ url: page, resourceType, frame: origin === undefined ? null : { origin } })
  test('only pages of the same site', () => {
    expect(from('sonjj-file://ab12')).toBe(true)
    expect(from('sonjj-file://ab123')).toBe(false)
    expect(from('https://a.b')).toBe(false)
    expect(from('null')).toBe(false)
    expect(from(undefined)).toBe(false)
    expect(from('https://a.b', 'mainFrame')).toBe(true)
    expect(isFromSamePage({ url: 'https://a.b/c', resourceType: 'xhr', frame: null })).toBe(true)
  })
  test('a frame that showed another site, when it is in the page', () => {
    const load = (parent: string, resourceType = 'subFrame') => isFromSamePage({ url: page, resourceType, frame: { origin: 'https://a.b', parent: { origin: parent } } })
    expect(load('sonjj-file://ab12')).toBe(true)
    expect(load('https://a.b')).toBe(false)
    expect(load('sonjj-file://ab12', 'xhr')).toBe(false)
  })
  test('a frame that is gone', () => {
    const frame = { get origin(): string { throw new Error('disposed') } }
    expect(isFromSamePage({ url: page, resourceType: 'image', frame })).toBe(false)
  })
  test('no address is the same site as something else', () => {
    expect(isSameSite('https://a.b', 'https://a.b')).toBe(false)
  })
})

describe('answers', () => {
  const big = () => Uint8Array.from({ length: 2_500_000 }, (_, i) => i % 251)
  const open = async (name: string, content: string | Uint8Array) => { put(name, content); return pages.address(`/root/${name}`, 'here') }

  test('a large file whole, in parts', async () => {
    const response = await get(await open('v.mp4', big()))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('video/mp4')
    expect(Buffer.compare(Buffer.from(await response.arrayBuffer()), Buffer.from(big()))).toBe(0)
    expect(asked.filter(({ op }) => op === 'pageRead').length).toBe(5)
  })

  test('a range', async () => {
    const address = await open('v.mp4', big())
    for (const [range, start, end] of [['bytes=2400000-', 2_400_000, 2_499_999], ['bytes=5-9', 5, 9], ['bytes=-3', 2_499_997, 2_499_999]] as const) {
      const response = await get(address, { range })
      expect(response.status).toBe(206)
      expect(response.headers.get('content-range')).toBe(`bytes ${start}-${end}/2500000`)
      expect(Buffer.compare(Buffer.from(await response.arrayBuffer()), Buffer.from(big().slice(start, end + 1)))).toBe(0)
    }
    expect((await get(address, { range: 'bytes=9999999-' })).status).toBe(416)
    expect(rangeOf('bytes=0-', 0)).toBe('invalid')
    expect(rangeOf('bytes=1-2,4-5', 9)).toBeNull()
  })

  test('no more is read than is asked for', async () => {
    const address = await open('v.mp4', big())
    const readFor = async (headers: Record<string, string>, method = 'GET') => {
      asked = []
      const response = await pages.respond(new Request(address, { method, headers }))
      const { byteLength } = await response.arrayBuffer()
      return [response.headers.get('content-length'), byteLength, asked.reduce((sum, { offset, length }) => sum + Math.min(length!, 2_500_000 - offset!), 0)]
    }
    expect(await readFor({ range: 'bytes=0-1' })).toEqual(['2', 2, 2])
    expect(await readFor({ range: 'bytes=1000-1999' })).toEqual(['1000', 1000, 1000])
    expect(await readFor({ range: 'bytes=-1000' })).toEqual(['1000', 1000, 1000])
    expect(await readFor({}, 'HEAD')).toEqual(['2500000', 0, 0])
    put('small.txt', 'abc')
    const small = await get(address.replace('v.mp4', 'small.txt'), { range: 'bytes=-9' })
    expect(await small.text()).toBe('abc')
  })

  test('letters written as the file says', async () => {
    const typeOf = async (name: string, content: string) => (await get(await open(name, content))).headers.get('content-type')
    expect(await typeOf('a.html', '<meta charset="windows-1252">')).toBe('text/html')
    expect(await typeOf('b.html', '<meta http-equiv="Content-Type" content="text/html; charset=Shift_JIS">')).toBe('text/html')
    expect(await typeOf('c.html', '<!-- <meta charset="x"> --><p>')).toBe('text/html; charset=utf-8')
    expect(await typeOf('a.css', '@charset "latin1";')).toBe('text/css')
    expect(await typeOf('b.css', 'p {}')).toBe('text/css; charset=utf-8')
    expect(await typeOf('a.xml', '<?xml version="1.0" encoding="latin1"?>')).toBe('text/xml')
    expect(await typeOf('a.js', '// <meta charset=x>')).toBe('text/javascript; charset=utf-8')
  })

  test('stops when the file changes meanwhile', async () => {
    const response = await get(await open('v.mp4', big()))
    put('v.mp4', big(), '2')
    expect(response.arrayBuffer()).rejects.toThrow()
  })

  test('an empty file', async () => {
    const response = await get(await open('a.html', ''))
    expect([response.status, await response.text()]).toEqual([200, ''])
  })

  test('a folder goes to its index.html, with links that start there', async () => {
    const address = await open('a.html', 'x')
    put('docs/index.html', 'docs')
    const moved = await get(address.replace('a.html', 'docs?x=1'))
    expect([moved.status, moved.headers.get('location')]).toEqual([302, '/docs/?x=1'])
    expect(await (await get(address.replace('a.html', 'docs/'))).text()).toBe('docs')
  })

  test('not there, or from before a restart', async () => {
    const address = await open('a.html', 'x')
    expect((await get(address.replace('a.html', 'b.html'))).status).toBe(404)
    expect((await get(pageAddress('abc', 'a.html'))).status).toBe(410)
    expect((await get(address.replace('a.html', '%E0%A4%A'))).status).toBe(400)
  })
})
