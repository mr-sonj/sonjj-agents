import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FileContent, FileEntry, FileMatch, NoteGraph, TextSearchResult, WriteResult } from '@craft-agent/shared/sonjj/files/types'
import { Explorer, type ExplorerRequest, MAX_BYTES } from './operations'
import { LinkFinder, linksIn } from './links'
import { replaceFile } from './replace-file'
import { resolveLink, resolvePath } from './resolve-link'
import { tagMatchesIn, tagsIn } from './search-text'
import { formatDate, parseNow } from './templates'
import { walk } from './walk'

let base: string
let root: string
let outside: string
let bin: string
let explorer: Explorer

const run = <T>(request: ExplorerRequest) => explorer.run(request) as Promise<T>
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

  test('a folder at the top of the disk, such as D:\\Notes', async () => {
    const top = new Explorer('/opt', join(base, 'ws'), async () => {}, () => [])
    expect(await top.allowed('/opt')).toBe('/opt')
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

test('graph: notes, pictures, tags and missing notes, with each link once', async () => {
  put('a.md', '---\ntags: [x]\n---\n[[b]] [[b]] [b](docs/b.md) [[a]] [[gone]] [[Gone#Part]] ![[pic.png]] [f](docs) [m](old.md) [[run.sh]]')
  put('docs/b.md', '[[a]] `[[c]]` #X/y #x')
  put('docs/c.md')
  for (const name of ['pic.png', 'alone.pdf', 'run.sh', 'other.sh']) put(name)
  put('.hidden/d.md', '[[c]]')
  const graphOf = async (shown?: string[]) => {
    const { nodes, links } = await run<NoteGraph>({ op: 'graph', shown })
    const name = (i: number) => nodes[i]!.path.replace(`${root}/`, '')
    expect(nodes.every(({ kind, created }) => (kind === 'note') === (created !== undefined))).toBe(true)
    return { nodes: nodes.map(({ kind }, i) => `${kind} ${name(i)}`).sort(), links: links.map(([a, b]) => `${name(a)} > ${name(b)}`).sort() }
  }
  expect(await graphOf()).toEqual({
    nodes: ['file alone.pdf', 'file pic.png', 'file run.sh', 'missing gone', 'missing old', 'note a.md', 'note docs/b.md', 'note docs/c.md', 'tag X/y', 'tag x'],
    links: ['a.md > docs/b.md', 'a.md > gone', 'a.md > old', 'a.md > pic.png', 'a.md > run.sh', 'a.md > x', 'docs/b.md > X/y', 'docs/b.md > a.md', 'docs/b.md > x'],
  })
  expect((await graphOf(['.hidden'])).links).toContain('.hidden/d.md > docs/c.md')
})

test('graph: missing notes with one name in different folders stay apart', async () => {
  put('a.md', '[1](skills/one/SKILL.md) [2](./skills/two/SKILL.md) [3](skills/two/SKILL.md) [4](old.md) [[old]]')
  const { nodes, links } = await run<NoteGraph>({ op: 'graph' })
  expect(nodes.filter(({ kind }) => kind === 'missing').map(({ path }) => path)).toEqual(['skills/one/SKILL', 'skills/two/SKILL', 'old'])
  expect(links).toHaveLength(3)
})

test('graph: a file the app never opens is there by name only', async () => {
  put('a.md', '[[secrets]]')
  put('secrets.md', '[[project x]] [[a]] #hidden')
  const { nodes, links } = await run<NoteGraph>({ op: 'graph' })
  expect(nodes.map(({ path }) => path.replace(`${root}/`, '')).sort()).toEqual(['a.md', 'secrets.md'])
  expect(links.map(([from, to]) => [nodes[from]!.path, nodes[to]!.path])).toEqual([[join(root, 'a.md'), join(root, 'secrets.md')]])
})

test('graph: no tags in HTML comments', async () => {
  put('a.md', '# Part <!-- nodeColor: #0ea5e9 --> #real\n<!--\n#two\n-->\n`<!--` #after `-->`')
  const { nodes } = await run<NoteGraph>({ op: 'graph' })
  expect(nodes.filter(({ kind }) => kind === 'tag').map(({ path }) => path)).toEqual(['real', 'after'])
})

test('the home folder: no app data in the search, and no reading of every note in it', async () => {
  const note = put('note.md')
  put('other.md', '[[note]]')
  put('Library/app/note.md')
  put('work/Library/note.md')
  expect(await walk(root, [], root)).toEqual(['/note.md', '/other.md', '/work/Library/note.md'].sort())
  const atHome = new Explorer(root, join(base, 'ws'), async () => {}, () => [], root)
  expect(await atHome.run({ op: 'backlinks', path: note })).toEqual([])
  expect(await atHome.run({ op: 'graph' })).toBe(null)
  expect(await run<string[]>({ op: 'backlinks', path: note })).toHaveLength(1)
})

describe('text in notes', () => {
  const search = (query: string, more = {}) => run<TextSearchResult>({ op: 'searchText', query, ...more })

  test('is found with or without accents and capitals, and marked where it stands', async () => {
    put('a.md', 'đầu\r\n  Ghi CHÚ nhỏ\r\n')
    put('sub/b.md', 'x ghi chú'.normalize('NFD') + ' y')
    put('c.ts', 'ghi chu')
    put('d.md', 'ghi\nchu')
    for (const query of ['ghi chu', 'Ghi chú', ' ghi chú ']) {
      const { notes, more } = await search(query)
      expect(notes.map(note => [note.name, note.folder])).toEqual([['a.md', ''], ['b.md', 'sub']])
      expect(more).toBe(false)
      expect(notes[0]!.matches).toEqual([{ line: 2, column: 2, length: 7, text: '  Ghi CHÚ nhỏ', at: 2 }])
      const { text, at, length } = notes[1]!.matches[0]!
      expect(text.slice(at, at + length).normalize('NFC')).toBe('ghi chú')
    }
  })

  test('of a long line shows the part with the match', async () => {
    put('a.md', `${'x'.repeat(5000)} here ${'y'.repeat(5000)}`)
    const match = (await search('here')).notes[0]!.matches[0]!
    expect(match.column).toBe(5001)
    expect(match.text.slice(match.at, match.at + match.length)).toBe('here')
    expect(match.text.length).toBeLessThanOrEqual(200)
  })

  test('says when there is more, and leaves out secrets, hidden folders and single letters', async () => {
    put('a.md', 'same\n'.repeat(6))
    put('.agents/b.md', 'same')
    symlinkSync(put('.env', 'same'), join(root, 'c.md'))
    const { notes, more } = await search('same')
    expect(notes.map(note => [note.name, note.matches.length])).toEqual([['a.md', 5]])
    expect(more).toBe(true)
    expect((await search('same', { shown: ['.agents'] })).notes).toHaveLength(2)
    expect((await search('s')).notes).toEqual([])
  })
})

describe('pictures put into a note', () => {
  const attach = (note: string, name = 'a.png', bytes = 'x') =>
    run<{ path: string; link: string }>({ op: 'attach', note, name, data: Buffer.from(bytes).toString('base64') })
  const at = async (...args: Parameters<typeof attach>) => (await attach(...args)).path.slice(root.length)

  test('go to the nearest assets folder, or a new one next to the note', async () => {
    expect(await at(put('p/n.md'))).toBe('/p/assets/a.png')
    put('q/assets/x.md')
    expect(await at(put('q/deep/er/n.md'))).toBe('/q/assets/a.png')
  })

  test('go where Obsidian puts them', async () => {
    const note = put('p/n.md')
    for (const [set, expected] of [['files/pics', '/files/pics/a.png'], ['./', '/p/a.png'], ['./own', '/p/own/a.png'], ['/', '/a.png'], ['../../out', '/p/assets/a.png']]) {
      put('.obsidian/app.json', JSON.stringify({ attachmentFolderPath: set }))
      expect(await at(note)).toBe(expected!)
    }
    put('.obsidian/app.json', '{ broken')
    expect(await at(note)).toBe('/p/assets/a 1.png')
    expect(existsSync(join(base, 'out'))).toBe(false)
  })

  test('replace nothing, and are linked by a name that finds them', async () => {
    const note = put('n.md')
    const first = await attach(note, 'a.png', 'one')
    const second = await attach(note, 'a.png', 'two')
    expect([first.link, second.link]).toEqual(['a.png', 'a 1.png'])
    expect(readFileSync(first.path, 'utf8')).toBe('one')
    const other = await attach(put('other/n.md'), 'odd [x]|#.png')
    expect(other.link).toBe('odd -x-.png')
    put('z/b.png')
    const twice = await attach(note, 'b.png')
    expect(twice.link).toBe('assets/b.png')
    expect(await run<string | null>({ op: 'resolveLink', from: note, target: twice.link })).toBe(twice.path)
  })

  test('are pictures, not too large, in the root', async () => {
    const note = put('n.md')
    await expect(attach(note, 'a.sh')).rejects.toThrow('Not a picture')
    await expect(attach(note, 'a.png', 'x'.repeat(10 * 1024 * 1024 + 1))).rejects.toThrow('too large')
    await expect(attach(join(outside, 'n.md'))).rejects.toThrow('Access denied')
    expect(await at(note, '../../a.png')).toBe('/assets/-..-a.png')
  })
})

describe('renaming with links', () => {
  const rename = async (path: string, name: string, more = {}) => {
    const count = await run<{ links: number; notes: number }>({ op: 'linksTo', path: join(root, path), name, ...more })
    const { entry, failed } = await run<{ entry: FileEntry; failed: string[] }>({ op: 'renameAndUpdate', path: join(root, path), name, ...more })
    return { ...count, path: entry.path.slice(root.length + 1), failed: failed.map(note => note.slice(root.length + 1)) }
  }
  const text = (path: string) => readFileSync(join(root, path), 'utf8')

  test('every way to write a link is kept', async () => {
    put('d/Old.md', 'self [[Old#x]]')
    put('n.md', [
      '---', 'up: "[[Old]]"', '---',
      '[[Old]] [[old#Part|shown]] ![[Old.md]] [[d/Old]] [[/d/Old]] | [[ Old \\| x ]] |',
      '[a](d/Old.md) [b](./d/Old) [c](<d/Old.md#x>) [e](/d/Old.md "title")',
      `[f](${root}/d/Old.md)`, 'older [[Older]] https://x.y/Old.md',
    ].join('\r\n'))
    put('d/m.md', '[up](Old.md) [root](d/Old.md)')
    const result = await rename('d/Old.md', 'Kế hoạch (2).md')
    expect(result).toEqual({ links: 15, notes: 3, path: 'd/Kế hoạch (2).md', failed: [] })
    expect(text('d/Kế hoạch (2).md')).toBe('self [[Kế hoạch (2)#x]]')
    expect(text('n.md')).toBe([
      '---', 'up: "[[Kế hoạch (2)]]"', '---',
      '[[Kế hoạch (2)]] [[Kế hoạch (2)#Part|shown]] ![[Kế hoạch (2).md]] [[d/Kế hoạch (2)]] [[/d/Kế hoạch (2)]] | [[ Kế hoạch (2) \\| x ]] |',
      '[a](d/Kế%20hoạch%20%282%29.md) [b](./d/Kế%20hoạch%20%282%29) [c](<d/Kế hoạch (2).md#x>) [e](/d/Kế%20hoạch%20%282%29.md "title")',
      `[f](${root}/d/Kế%20hoạch%20%282%29.md)`, 'older [[Older]] https://x.y/Old.md',
    ].join('\r\n'))
    expect(text('d/m.md')).toBe('[up](Kế%20hoạch%20%282%29.md) [root](d/Kế%20hoạch%20%282%29.md)')
    expect((await run<string[]>({ op: 'backlinks', path: join(root, result.path) })).length).toBe(2)
  })

  test('links in code are text', async () => {
    put('Old.md')
    const code = '`[[Old]]`\n\n```\n[[Old]]\n```\n'
    put('n.md', `${code}[[Old]]`)
    expect(await rename('Old.md', 'New.md')).toMatchObject({ links: 1 })
    expect(text('n.md')).toBe(`${code}[[New]]`)
  })

  test('only links to this file, and by path when the new name is taken elsewhere', async () => {
    put('a/Old.md'); put('b/Old.md'); put('b/New.md')
    put('a/n.md', '[[Old]] [[New]]')
    put('b/n.md', '[[Old]] [[New]]')
    expect(await rename('a/Old.md', 'New.md')).toMatchObject({ links: 2, failed: [] })
    // `New` led to b, and would lead to a now
    expect(text('a/n.md')).toBe('[[New]] [[b/New]]')
    expect(text('b/n.md')).toBe('[[Old]] [[New]]')
  })

  test('a folder: links into it and out of it', async () => {
    put('old/in.md', '[[in2]] [out](../out.md) [self](../old/in2.md)')
    put('old/in2.md'); put('old/pic.png')
    put('out.md', '[[in]] [[old/in]] ![](old/pic.png)')
    expect(await rename('old', 'new')).toEqual({ links: 3, notes: 2, path: 'new', failed: [] })
    expect(text('new/in.md')).toBe('[[in2]] [out](../out.md) [self](in2.md)')
    expect(text('out.md')).toBe('[[in]] [[new/in]] ![](new/pic.png)')
  })

  test('only the case of a name, or a file nobody links to: nothing to change', async () => {
    put('Old.md'); put('n.md', '[[old]]')
    expect(await rename('Old.md', 'OLD.md')).toMatchObject({ links: 0, notes: 0, failed: [] })
    expect(text('n.md')).toBe('[[old]]')
  })

  test('says which notes it left alone', async () => {
    put('Old.md')
    put('open.md', '[[Old]]'); put('locked.md', '[[Old]]')
    put('bytes.md', Buffer.concat([Buffer.from('[[Old]] '), Buffer.from([0xe9])])); put('fine.md', '[[Old]]')
    chmodSync(join(root, 'locked.md'), 0o444)
    const { failed } = await rename('Old.md', 'New.md', { skip: [join(root, 'open.md')] })
    expect(failed.sort()).toEqual(['bytes.md', 'locked.md', 'open.md'])
    expect(text('fine.md')).toBe('[[New]]')
    expect(text('open.md')).toBe('[[Old]]')
    expect(readFileSync(join(root, 'bytes.md')).at(-1)).toBe(0xe9)
  })

  test('a name that cannot stand in a link is said, not written', async () => {
    put('Old.md'); put('n.md', '[[Old]] [a](Old.md)')
    expect(await rename('Old.md', 'a#b.md')).toMatchObject({ links: 2, notes: 1, failed: ['n.md'] })
    expect(text('n.md')).toBe('[[Old]] [a](a%23b.md)')
    // Also when there is no other link: the user is asked before
    put('Two.md'); put('m.md', '[[Two]]')
    expect(await rename('Two.md', 'C#.md')).toMatchObject({ links: 1, notes: 1, failed: ['m.md'] })
  })

  test('links below code in a line are links, and names have parentheses', async () => {
    put('a/Old.md'); put('a/pic (1).png')
    put('n.md', '```npm i``` installs it\n[[a/Old]] ![](a/pic%20(1).png) [x](a/Old.md "t (u)")')
    expect(await rename('a', 'b')).toMatchObject({ links: 3, failed: [] })
    expect(text('n.md')).toBe('```npm i``` installs it\n[[b/Old]] ![](b/pic%20%281%29.png) [x](b/Old.md "t (u)")')
  })

  test('spaces of every kind lead to the file', async () => {
    put('pic.png'); put('n.md', '![](pic.png)')
    const { path } = await rename('pic.png', 'Shot 9.05\u202fAM\u00a0(ý).png')
    expect(text('n.md')).toBe('![](Shot%209.05%E2%80%AFAM%C2%A0%28ý%29.png)')
    expect(await run<string[]>({ op: 'backlinks', path: join(root, path) })).toEqual([join(root, 'n.md')])
  })

  test('links to folders follow them', async () => {
    put('docs/a.md')
    put('n.md', '[1](docs/) [2](./docs) [3](/docs/) [4](nope/)'); put('x/n.md', '[5](../docs) [6](docs/)')
    expect(await rename('docs', 'my docs')).toMatchObject({ links: 5, notes: 2, failed: [] })
    expect(text('n.md')).toBe('[1](my%20docs/) [2](./my%20docs) [3](/my%20docs/) [4](nope/)')
    expect(text('x/n.md')).toBe('[5](../my%20docs) [6](my%20docs/)')
  })

  test('changes nothing when the name is taken', async () => {
    put('Old.md'); put('New.md'); put('n.md', '[[Old]]')
    await expect(run({ op: 'renameAndUpdate', path: join(root, 'Old.md'), name: 'New.md' })).rejects.toThrow('Already there')
    expect(text('n.md')).toBe('[[Old]]')
  })
})

test('a link leads to the same file, looked for on disk or in the list', async () => {
  const files = ['a.md', 'b/a.md', 'b/c/a.md', 'b/v1.2.md', 'b/v1.2', 'd/pic.png', 'd/b/a.md', 'Kế.md', 'x', 'x.md', 'd/x/y.md']
  for (const file of files) put(file)
  const finder = new LinkFinder(root, await walk(root))
  for (const target of ['/a.md', '/b/a', '/c/a.md', '/d/pic.png']) {
    for (const from of ['b/a.md', 'd/x/y.md']) {
      expect(finder.find(`/${from}`, { target, byPath: true })).toBe((await resolvePath(root, join(root, from), target))?.slice(root.length) ?? null)
    }
  }
  const targets = ['a', 'A.md', 'b/a', 'c/a', '../a', '../../b/a', './a', 'v1.2', 'pic.png', 'd/pic.png', 'kế', 'x', 'x/y', 'y', 'nope', 'b/', '..']
  const below = (path: string | null) => path && path.slice(root.length)
  for (const from of files.filter(file => file.endsWith('.md'))) {
    for (const target of targets) {
      const where = `${target} in ${from}: `
      expect(where + finder.find(`/${from}`, { target, byPath: false })).toBe(where + below(await resolveLink(root, join(root, from), target)))
      expect(where + finder.find(`/${from}`, { target, byPath: true })).toBe(where + below(await resolvePath(root, join(root, from), target)))
    }
  }
})

test('renaming leaves a link out of the root alone', async () => {
  put('a.md'); put('n.md', '[out](../a.md) [[a]]')
  await run({ op: 'renameAndUpdate', path: join(root, 'a.md'), name: 'b.md' })
  expect(readFileSync(join(root, 'n.md'), 'utf8')).toBe('[out](../a.md) [[b]]')
})

test('a color in HTML is no tag, and a tag below code in a line is one', () => {
  expect(tagMatchesIn('<b style="color: #ff0000">x</b>', 'ff0000').matches).toEqual([])
  expect(tagMatchesIn('```npm i``` x\n#work', 'work').matches.map(({ line }) => line)).toEqual([2])
})

describe('a file that is no note at heart', () => {
  // Each took minutes at this size when a pattern went through the rest of the line from every place in it
  const long = (part: string) => part.repeat(Math.ceil(MAX_BYTES / part.length))
  const odd: Record<string, string> = {
    'open HTML tags': long('<a'), 'open comments': long('<!-- '), 'open addresses': long('](<a'), 'open titles': long('](a x'),
    'one run of ticks': `x${long('`')}`, 'a fence of ticks before one more': `${long('`')}x\``,
  }
  for (const [name, text] of Object.entries(odd)) {
    test(`${name} do not hold up the server`, () => {
      const start = performance.now()
      expect(linksIn(text)).toEqual([])
      expect([...tagsIn(text)]).toEqual([])
      expect(performance.now() - start).toBeLessThan(4000)
    })
  }

  test('what is closed is still passed over', () => {
    const tags = (text: string) => [...tagsIn(text)].map(({ tag }) => tag)
    expect(tags('<!-- #a --> #b <!-- #c')).toEqual(['b', 'c'])
    expect(tags('<font color= #fff> #a `` #b ` #c `` #d')).toEqual(['a', 'd'])
    expect(linksIn('`[[a]]` [[b]] [x](c.md "of (some) use") [y](<d e.md>)').map(({ target }) => target)).toEqual(['b', 'c.md', 'd e.md'])
  })
})

describe('tags', () => {
  const lines = async (query: string) => (await run<TextSearchResult>({ op: 'searchText', query })).notes
    .map(({ name, matches }) => `${name}:${matches.map(({ line, text, at, length }) => `${line} ${text.slice(at, at + length)}`).join()}`).sort()

  test('are found whole, with those below them, in the text and the properties', async () => {
    put('a.md', '---\ntitle: work\ntags: [home, "work"]\n---\nabout #work and #workshop')
    put('b.md', '---\r\ntags:\r\n  - work/today\r\n  - x # work\r\nother:\r\n  - work\r\n---\r\n#Work/later')
    put('c.md', '`#work` a#work [x](#work)\n\n```\n#work\n```\nwork #workshop')
    expect(await lines('#work')).toEqual(['a.md:3 work,5 #work', 'b.md:3 work/today,8 #Work/later'])
    expect(await lines('#Work/')).toHaveLength(2)
  })

  test('are shown with the code next to them, and are none in the name of a link', async () => {
    put('a.md', 'fix `foo()` in the app #bug\r\n[[Note #bug]] #other')
    const { notes } = await run<TextSearchResult>({ op: 'searchText', query: '#bug' })
    expect(notes[0]!.matches.map(({ line, text }) => [line, text])).toEqual([[1, 'fix `foo()` in the app #bug']])
  })

  test('have accents; a number alone is none', async () => {
    put('a.md', 'x #ý-tưởng #12 #2026-plan')
    expect(await lines('#ý-tưởng')).toEqual(['a.md:1 #ý-tưởng'])
    expect(await lines('#2026-plan')).toEqual(['a.md:1 #2026-plan'])
    // As text
    expect(await lines('#12')).toEqual(['a.md:1 #12'])
  })
})

test('says when there are too many folders to look in all of them', async () => {
  const note = put('a.md', 'same')
  const links = () => run<object>({ op: 'linksTo', path: note, name: 'b.md' })
  const search = () => run<TextSearchResult>({ op: 'searchText', query: 'same' })
  expect(await links()).toEqual({ links: 0, notes: 0 })
  expect(await search()).not.toHaveProperty('partial')
  // With the root, one more than are looked in
  for (let i = 0; i < 5000; i++) mkdirSync(join(root, `f${i}`))
  expect(await links()).toEqual({ links: 0, notes: 0, partial: true })
  expect(await search()).toMatchObject({ partial: true, notes: [{ name: 'a.md' }] })
}, 30_000)

describe('moving to another folder', () => {
  const move = (path: string, folder: string) =>
    run<{ entry: FileEntry; failed: string[] }>({ op: 'renameAndUpdate', path: join(root, path), name: path.split('/').at(-1)!, folder: join(root, folder) })
  const text = (path: string) => readFileSync(join(root, path), 'utf8')

  test('keeps links to the note, and those in it', async () => {
    put('a/n.md', '[m](m.md) ![](../pic.png) [[m]] [[Other]]')
    put('a/m.md', '[n](n.md) [[n]] [[a/n|x]]')
    put('pic.png'); put('Other.md'); put('b/c/x.md')
    const { entry, failed } = await move('a/n.md', 'b/c')
    expect([entry.path, failed]).toEqual([join(root, 'b/c/n.md'), []])
    expect(existsSync(join(root, 'a/n.md'))).toBe(false)
    expect(text('b/c/n.md')).toBe('[m](../../a/m.md) ![](../../pic.png) [[m]] [[Other]]')
    expect(text('a/m.md')).toBe('[n](../b/c/n.md) [[n]] [[b/c/n|x]]')
    // And back
    await move('b/c/n.md', 'a')
    expect(text('a/n.md')).toBe('[m](m.md) ![](../pic.png) [[m]] [[Other]]')
  })

  test('keeps links to folders and to what is hidden', async () => {
    put('a/n.md', '![](../.img/x.png) [d](../docs/) [gone](../nope/) [out](../../outside)'); put('.img/x.png'); put('docs/b.md')
    await move('a/n.md', '.')
    expect(text('n.md')).toBe('![](.img/x.png) [d](docs/) [gone](../nope/) [out](../../outside)')
    await move('n.md', 'docs')
    expect(text('docs/n.md')).toContain('![](.img/x.png) [d](docs/)')
  })

  test('replaces nothing, and puts no folder into itself or out of the root', async () => {
    put('a/n.md', 'mine'); put('n.md', 'theirs'); put('a/b/x.md')
    await expect(move('a/n.md', '.')).rejects.toThrow('Already there')
    await expect(move('a', 'a/b')).rejects.toThrow('into itself')
    await expect(move('a', 'a')).rejects.toThrow('into itself')
    await expect(move('a/n.md', '../outside')).rejects.toThrow('Access denied')
    expect(text('n.md')).toBe('theirs')
    const { entry } = await move('a/b', '.')
    expect(entry).toEqual({ name: 'b', path: join(root, 'b'), kind: 'folder' })
    expect(existsSync(join(root, 'b/x.md'))).toBe(true)
  })
})

describe("today's note and templates", () => {
  const now = '2027-01-02T15:04:05'
  const daily = async () => (await run<{ path: string }>({ op: 'dailyNote', now })).path

  test('dates are written as Moment does', () => {
    const at = (format: string) => formatDate(format, parseNow(now))
    expect(at('YYYY-MM-DD HH:mm:ss')).toBe('2027-01-02 15:04:05')
    expect(at('dddd, Do MMMM [of] YY, h:m a')).toBe('Saturday, 2nd January of 27, 3:4 pm')
    // The first days of 2027 are in the last week of 2026
    expect(at('GGGG-[W]WW-E')).toBe('2026-W53-6')
    // Where weeks start on Sunday, the one with the 1st of January is the first
    expect(at('gggg-[W]ww')).toBe('2027-W01')
    expect(at('YYYY-MM-DDTHH:mm')).toBe('2027-01-02T15:04')
    expect(formatDate('HH:mmZ ZZ', parseNow(`${now}+07:00`))).toBe('15:04+07:00 +0700')
    expect([11, 12, 13, 21, 22, 23].map(day => formatDate('Do', parseNow(`2027-01-${day}T00:00:00`)))).toEqual(['11th', '12th', '13th', '21st', '22nd', '23rd'])
    expect(() => at('YYYY-LL')).toThrow('not supported: LL')
    expect(() => at('Z')).toThrow('not supported: Z')
    expect(() => parseNow('tomorrow')).toThrow('Not a time')
  })

  test('the note is made once, and never emptied', async () => {
    const path = await daily()
    expect(path).toBe(join(root, '2027-01-02.md'))
    writeFileSync(path, 'mine')
    expect(await daily()).toBe(path)
    expect(readFileSync(path, 'utf8')).toBe('mine')
  })

  test('where Obsidian has it, from its template', async () => {
    put('.obsidian/daily-notes.json', JSON.stringify({ folder: 'days', format: 'YYYY/MM/DD', template: 'templates/day' }))
    put('templates/day.md', '# {{title}} {{date:DD.MM.}} {{ time }} {{other}}')
    const path = await daily()
    expect(path).toBe(join(root, 'days/2027/01/02.md'))
    expect(readFileSync(path, 'utf8')).toBe('# 02 02.01. 15:04 {{other}}')
    put('.obsidian/daily-notes.json', JSON.stringify({ folder: '../../outside' }))
    await expect(daily()).rejects.toThrow('Access denied')
  })

  test('templates are listed and filled in', async () => {
    put('Templates/b.md', '{{date}} {{title}}'); put('Templates/sub/a.md'); put('other.md')
    const found = await run<FileEntry[]>({ op: 'templates' })
    expect(found.map(({ name }) => name)).toEqual(['a', 'b'])
    expect(await run<{ text: string }>({ op: 'template', path: found[1]!.path, title: 'Ý $&', now })).toEqual({ text: '2027-01-02 Ý $&' })
    put('.obsidian/templates.json', JSON.stringify({ folder: '/sub/x/', dateFormat: 'D/M' })); put('sub/x/c.md', '{{date}}')
    expect((await run<FileEntry[]>({ op: 'templates' })).map(({ name }) => name)).toEqual(['c'])
    expect((await run<{ text: string }>({ op: 'template', path: join(root, 'sub/x/c.md'), title: '', now })).text).toBe('2/1')
  })
})
