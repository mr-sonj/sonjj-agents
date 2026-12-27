import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FileContent, FileEntry, FileMatch, FilesRequest, WriteResult } from '@craft-agent/shared/sonjj/files/types'
import { Explorer, MAX_BYTES } from './operations'
import { replaceFile } from './replace-file'
import { walk } from './walk'

let base: string
let root: string
let outside: string
let bin: string
let explorer: Explorer

const run = <T>(request: Exclude<FilesRequest, { op: 'root' }>) => explorer.run(request) as Promise<T>
const put = (name: string, text: string | Uint8Array = '') => {
  const path = join(root, name)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
  return path
}
const read = async (path: string) => {
  const content = await run<FileContent>({ op: 'read', path })
  if (!('text' in content)) throw new Error(content.unreadable)
  return content
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'files-')))
  root = join(base, 'root')
  outside = join(base, 'outside')
  bin = join(base, 'bin')
  for (const folder of [root, outside, bin, join(base, 'ws')]) mkdirSync(folder)
  explorer = new Explorer(root, join(base, 'ws'), async path => renameSync(path, join(bin, path.split('/').at(-1)!)), () => [])
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('list', () => {
  test('folders first, in natural order, without .git and node_modules; dot names included', async () => {
    for (const name of ['b10.md', 'b2.md', 'z/x.md', '.agents/a.md', '.git/x', 'node_modules/x']) put(name)
    const names = (await run<FileEntry[]>({ op: 'list', path: root })).map(entry => entry.name)
    expect(names).toEqual(['.agents', 'z', 'b2.md', 'b10.md'])
  })

  test('a link shows as what it leads to, and opens even outside the root', async () => {
    writeFileSync(join(outside, 'a.md'), 'hi')
    symlinkSync(outside, join(root, '.agents'))
    symlinkSync(join(base, 'gone'), join(root, 'broken'))
    const entries = await run<FileEntry[]>({ op: 'list', path: root })
    expect(entries.map(entry => [entry.name, entry.kind])).toEqual([['.agents', 'folder'], ['broken', 'file']])
    expect((await read(join(root, '.agents/a.md'))).text).toBe('hi')
  })
})

describe('what may be opened', () => {
  test('nothing outside the root', async () => {
    writeFileSync(join(outside, 'a.md'), '')
    for (const path of [join(outside, 'a.md'), join(root, '../outside/a.md'), 'a.md', `${root}-other/a.md`]) {
      await expect(run({ op: 'read', path })).rejects.toThrow('Access denied')
      await expect(run({ op: 'write', path, text: 'x', version: null })).rejects.toThrow('Access denied')
    }
    await expect(run({ op: 'list', path: outside })).rejects.toThrow('Access denied')
  })

  test('no secrets, not even through a link with an innocent name', async () => {
    const env = put('.env', 'KEY=1')
    symlinkSync(env, join(root, 'notes.md'))
    await expect(run({ op: 'read', path: env })).rejects.toThrow('sensitive')
    await expect(run({ op: 'read', path: join(root, 'notes.md') })).rejects.toThrow('sensitive')
  })

  test('binary, not UTF-8 and too large files are not text', async () => {
    expect(await run<FileContent>({ op: 'read', path: put('a.bin', new Uint8Array([1, 0, 2])) })).toEqual({ unreadable: 'binary' })
    expect(await run<FileContent>({ op: 'read', path: put('latin.txt', new Uint8Array([0x63, 0xe9])) })).toEqual({ unreadable: 'binary' })
    expect(await run<FileContent>({ op: 'read', path: put('big.txt', 'a'.repeat(MAX_BYTES + 1)) })).toEqual({ unreadable: 'too-large' })
  })
})

describe('write', () => {
  test('gives back every byte, byte order mark and line ends included', async () => {
    const text = '\uFEFFa\r\nb\nc\r\n'
    const path = put('a.md', text)
    const before = readFileSync(path)
    const content = await read(path)
    expect(content.text).toBe(text)
    await run({ op: 'write', path, ...content })
    expect(readFileSync(path).equals(before)).toBe(true)
  })

  test('a file changed or removed since it was read is left alone, unless told to overwrite', async () => {
    const path = put('a.md', 'one')
    const { version } = await read(path)
    writeFileSync(path, 'from the agent')
    expect(await run<WriteResult>({ op: 'write', path, text: 'mine', version })).toEqual({ conflict: true })
    expect(readFileSync(path, 'utf8')).toBe('from the agent')
    rmSync(path)
    expect(await run<WriteResult>({ op: 'write', path, text: 'mine', version })).toEqual({ conflict: true })
    expect(existsSync(path)).toBe(false)
    const saved = await run<{ version: string }>({ op: 'write', path, text: 'mine', version: null })
    expect(await run<(string | null)[]>({ op: 'stat', paths: [path, join(root, 'none')] })).toEqual([saved.version, null])
  })
})

describe('a save', () => {
  test('replaces the file whole: the old text is there until the new one is', async () => {
    const path = put('a.md', 'old')
    let seen = ''
    expect(await replaceFile(path, 'new', async () => { seen = readFileSync(path, 'utf8'); return true })).toBe(true)
    expect([seen, readFileSync(path, 'utf8')]).toEqual(['old', 'new'])
    expect(await replaceFile(path, 'late', async () => false)).toBe(false)
    await expect(replaceFile(path, 'late', async () => { throw new Error('gone') })).rejects.toThrow('gone')
    expect(readFileSync(path, 'utf8')).toBe('new')
    expect(readdirSync(root)).toEqual(['a.md'])
  })

  test('keeps permissions, links and other names of the file', async () => {
    const path = put('run.sh', 'old')
    chmodSync(path, 0o750)
    utimesSync(path, 1e9, 1e9)
    symlinkSync(path, join(root, 'link.sh'))
    await run({ op: 'write', path: join(root, 'link.sh'), text: 'new', version: null })
    expect(lstatSync(join(root, 'link.sh')).isSymbolicLink()).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('new')
    expect(statSync(path).mode & 0o777).toBe(0o750)
    if (process.platform === 'darwin') expect(statSync(path).birthtimeMs).toBeLessThan(1.1e12)

    linkSync(path, join(root, 'same.sh'))
    await run({ op: 'write', path, text: 'newer', version: null })
    expect(readFileSync(join(root, 'same.sh'), 'utf8')).toBe('newer')
  })

  test('does not get around a read-only file, and works in a read-only folder', async () => {
    const path = put('sub/a.md', 'old')
    chmodSync(path, 0o440)
    await expect(run({ op: 'write', path, text: 'new', version: null })).rejects.toThrow()
    chmodSync(path, 0o640)
    chmodSync(join(root, 'sub'), 0o550)
    try {
      await run({ op: 'write', path, text: 'new', version: null })
    } finally {
      chmodSync(join(root, 'sub'), 0o750)
    }
    expect(readFileSync(path, 'utf8')).toBe('new')
  })
})

test('a file outside the root says nothing about the others', async () => {
  const path = put('a.md', 'one')
  const { version } = await read(path)
  expect(await run<unknown>({ op: 'stat', paths: [join(outside, 'a.md'), path] })).toEqual([{ unknown: true }, version])
})

test('a save repeated because its answer got lost is no conflict', async () => {
  const path = put('a.md', 'one')
  const { version } = await read(path)
  const saved = await run<WriteResult>({ op: 'write', path, text: 'two!', version })
  expect(await run<WriteResult>({ op: 'write', path, text: 'two!', version })).toEqual(saved)
})

describe('create and rename', () => {
  test('never replace what is there', async () => {
    const a = put('a.md', 'a')
    const b = put('b.md', 'b')
    await expect(run({ op: 'create', folder: root, name: 'a.md', kind: 'file' })).rejects.toThrow('Already there')
    await expect(run({ op: 'rename', path: a, name: 'b.md' })).rejects.toThrow('Already there')
    expect(readFileSync(b, 'utf8')).toBe('b')
  })

  test('make files and folders, and change only the case of a name', async () => {
    expect(await run<FileEntry>({ op: 'create', folder: root, name: 'sub', kind: 'folder' })).toMatchObject({ kind: 'folder' })
    const { path } = await run<FileEntry>({ op: 'create', folder: join(root, 'sub'), name: ' note.md ', kind: 'file' })
    expect(await run<FileEntry>({ op: 'rename', path, name: 'Note.md' })).toEqual({ name: 'Note.md', path: join(root, 'sub/Note.md'), kind: 'file' })
    expect(readdirSync(join(root, 'sub'))).toEqual(['Note.md'])
  })

  test('refuse names that are paths', async () => {
    const path = put('a.md')
    for (const name of ['../x', 'x/y', 'x\\y', '..', '.', ' ']) {
      await expect(run({ op: 'create', folder: root, name, kind: 'file' })).rejects.toThrow('Not a usable name')
      await expect(run({ op: 'rename', path, name })).rejects.toThrow('Not a usable name')
    }
  })
})

describe('trash', () => {
  test('takes the link, not what it leads to', async () => {
    writeFileSync(join(outside, 'a.md'), 'keep')
    symlinkSync(join(outside, 'a.md'), join(root, 'link.md'))
    await run({ op: 'trash', path: join(root, 'link.md') })
    expect(readFileSync(join(outside, 'a.md'), 'utf8')).toBe('keep')
    expect(lstatSync(join(bin, 'link.md')).isSymbolicLink()).toBe(true)
  })

  test('refuses the root and folders the app uses', async () => {
    const ws = join(root, 'data/ws')
    mkdirSync(ws, { recursive: true })
    explorer = new Explorer(root, ws, async () => { throw new Error('moved') }, () => [])
    for (const path of [root, join(root, 'data'), ws]) {
      await expect(run({ op: 'trash', path })).rejects.toThrow('The app uses')
      await expect(run({ op: 'rename', path, name: 'x' })).rejects.toThrow('The app uses')
    }
  })

  test('refuses a folder another workspace works in', async () => {
    const other = join(base, 'other')
    mkdirSync(join(root, 'clients/x'), { recursive: true })
    mkdirSync(other)
    writeFileSync(join(other, 'config.json'), JSON.stringify({ id: 'o', name: 'o', slug: 'o', defaults: { workingDirectory: join(root, 'clients/x') }, createdAt: 1, updatedAt: 1 }))
    explorer = new Explorer(root, join(base, 'ws'), async () => { throw new Error('moved') }, () => [other])
    await expect(run({ op: 'trash', path: join(root, 'clients') })).rejects.toThrow('The app uses')
    await expect(run({ op: 'rename', path: join(root, 'clients'), name: 'x' })).rejects.toThrow('The app uses')
  })

  test('keeps the file when the trash does not work', async () => {
    const path = put('a.md')
    explorer = new Explorer(root, join(base, 'ws'), async () => { throw new Error('no trash') }, () => [])
    await expect(run({ op: 'trash', path })).rejects.toThrow('no trash')
    expect(existsSync(path)).toBe(true)
  })
})

describe('resolveLink', () => {
  const link = (from: string, target: string) => run<string | null>({ op: 'resolveLink', from: join(root, from), target })

  test('path from the root, then from the file, then the nearest name', async () => {
    for (const name of ['from/a.md', 'note.md', 'from/deep/other.md', 'far/away/other.md', 'from/near.md']) put(name)
    expect(await link('from/a.md', 'note')).toBe(join(root, 'note.md'))
    expect(await link('from/a.md', 'near')).toBe(join(root, 'from/near.md'))
    expect(await link('from/a.md', 'OTHER')).toBe(join(root, 'from/deep/other.md'))
    expect(await link('from/a.md', 'away/other')).toBe(join(root, 'far/away/other.md'))
    expect(await link('from/a.md', 'missing')).toBe(null)
  })

  test('an ordinary link is a path from its file, then from the root, or absolute', async () => {
    for (const name of ['README.md', 'docs/README.md', 'docs/a.md', 'top.md', 'far/other.md']) put(name)
    writeFileSync(join(outside, 'a.md'), '')
    const follow = (target: string) => run<string | null>({ op: 'resolveLink', from: join(root, 'docs/a.md'), target, byPath: true })
    expect(await follow('README.md')).toBe(join(root, 'docs/README.md'))
    expect(await follow('../README.md')).toBe(join(root, 'README.md'))
    expect(await follow('top.md')).toBe(join(root, 'top.md'))
    expect(await follow('other.md')).toBe(null)
    expect(await follow(join(root, 'far/other.md'))).toBe(join(root, 'far/other.md'))
    expect(await follow('/far/other.md')).toBe(join(root, 'far/other.md'))
    expect(await follow(join(outside, 'a.md'))).toBe(null)
  })

  test('gives the path as it is on disk, so one file opens in one tab', async () => {
    put('Docs/README.md')
    for (const name of ['docs/readme', 'DOCS/README.md']) expect(await link('n.md', name)).toBe(join(root, 'Docs/README.md'))
  })

  test('names with dots, accents in either form, and nothing outside the root', async () => {
    put('x/v1.2.md')
    put(`x/${'Ghi chú'.normalize('NFD')}.md`)
    writeFileSync(join(outside, 'a.md'), '')
    expect(await link('n.md', 'v1.2')).toBe(join(root, 'x/v1.2.md'))
    expect(await link('n.md', 'Ghi chú'.normalize('NFC'))).toContain('/x/')
    expect(await link('n.md', '../outside/a')).toBe(null)
  })
})

describe('finding files', () => {
  const names = async (query: string, shown?: string[]) => (await run<FileMatch[]>({ op: 'search', query, shown })).map(match => match.path.slice(root.length + 1))

  test('by name first, then by path, with or without accents', async () => {
    for (const name of ['chu/x.md', 'Ghi chú.md', 'a/chú thích.md', 'Đầu.md']) put(name)
    expect(await names('chu')).toEqual(['a/chú thích.md', 'Ghi chú.md', 'chu/x.md'])
    expect(await names('dau')).toEqual(['Đầu.md'])
    expect(await names('a thich')).toEqual(['a/chú thích.md'])
  })

  test('says what to link: the name, or the path when the name is not enough', async () => {
    for (const name of ['one.md', 'a/two.md', 'b/two.md', 'pic.png', 'c#.md']) put(name)
    const links = Object.fromEntries((await run<FileMatch[]>({ op: 'search', query: '' })).map(match => [match.path.slice(root.length + 1), match.link]))
    expect(links).toEqual({ 'one.md': 'one', 'a/two.md': 'a/two', 'b/two.md': 'b/two', 'pic.png': 'pic.png', 'c#.md': null })
  })

  test('in dot folders only once shown, through links, and never round in circles', async () => {
    writeFileSync(join(outside, 'deep.md'), '')
    symlinkSync(root, join(outside, 'back'))
    symlinkSync(outside, join(outside, 'self'))
    symlinkSync(outside, join(root, '.agents'))
    expect(await names('deep')).toEqual([])
    expect(await names('deep', ['.agents'])).toEqual(['.agents/deep.md'])
    const link = { op: 'resolveLink', from: put('n.md'), target: 'deep' } as const
    expect(await run<string | null>(link)).toBe(null)
    expect(await run<string | null>({ ...link, shown: ['.agents'] })).toBe(join(root, '.agents/deep.md'))
  })
})

test('backlinks: the notes whose links lead to this very file', async () => {
  const note = put('docs/note.md', '[[note]]')
  put('other/note.md')
  put('docs/near.md', 'see [[Note#Part|this]]')
  put('path.md', '[x](docs/note.md#a)')
  put('embed.md', 'a\r\n![[docs/note]]')
  put('other/far.md', '[[note]]')
  put('code.md', '```\n[[docs/note]]\n```\n`[[docs/note]]`')
  put('web.md', '[x](https://a.b/note.md) [[another]]')
  const found = await run<string[]>({ op: 'backlinks', path: note })
  expect(found.map(path => path.slice(root.length + 1)).sort()).toEqual(['docs/near.md', 'embed.md', 'path.md'])
})

test('the home folder: no app data in the search, and no reading of every note in it', async () => {
  const note = put('note.md')
  put('other.md', '[[note]]')
  put('Library/app/note.md')
  put('work/Library/note.md')
  expect(await walk(root, [], root)).toEqual(['/note.md', '/other.md', '/work/Library/note.md'].sort())
  const atHome = new Explorer(root, join(base, 'ws'), async () => {}, () => [], root)
  expect(await atHome.run({ op: 'backlinks', path: note })).toEqual([])
  expect(await run<string[]>({ op: 'backlinks', path: note })).toHaveLength(1)
})
