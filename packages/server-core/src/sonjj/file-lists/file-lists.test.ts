import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { withListsOf } from '@craft-agent/shared/sonjj/file-lists/regions'
import { linksIn } from '../files/links'
import { Explorer } from '../files/operations'
import { wantedIn } from './blocks'
import { FileLists, type Hooks } from './lists'

let base: string
let root: string

const put = (name: string, text = '') => {
  const path = join(root, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}
const get = (name: string) => readFileSync(join(root, name), 'utf8')
const note = (yaml: string) => `---\n${yaml}\n---\ntext`
const make = (hooks?: Hooks) => new FileLists(root, new Explorer(root, join(base, 'ws'), async () => {}, () => []), hooks)
const settle = async (lists = make()) => { for (let i = 0; i < 3; i++) await lists.refresh() }

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'lists-')))
  root = join(base, 'root')
  mkdirSync(root)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

test('what is asked for', () => {
  expect(wantedIn('<!-- file-list: docs -->')).toEqual({ folder: 'docs', deep: false, show: [] })
  expect(wantedIn('<!--file-list: docs/** | status, Owner-->')).toEqual({ folder: 'docs', deep: true, show: ['status', 'Owner'] })
  expect(wantedIn('<!-- file-list: ** -->')).toEqual({ folder: '.', deep: true, show: [] })
  expect(wantedIn('<!-- file-list: ./my notes/ -->')).toEqual({ folder: 'my notes', deep: false, show: [] })
  for (const line of ['<!-- file-list: -->', '<!-- /file-list -->', 'file-list: docs', 'see <!-- file-list: docs -->']) expect(wantedIn(line)).toBeNull()
})

describe('lists', () => {
  test('one line is enough, and the rest of the note stays', async () => {
    put('docs/b10.md', note('description: Ten'))
    put('docs/b2.md', note('description: >\n  Two\n  lines\nstatus: done\ntags: [a, b]\nversion: 1.10'))
    put('docs/plain.md', 'no properties')
    put('docs/picture.png')
    put('docs/deep/c.md')
    put('AGENTS.md', '# Rules\n\n<!-- file-list: docs | Status, tags, version -->\n\nAfter\n')
    await settle()
    expect(get('AGENTS.md')).toBe(`# Rules

<!-- file-list: docs | Status, tags, version -->
- [b2](docs/b2.md) (Status: done, tags: a, b, version: 1.10): Two lines
- [b10](docs/b10.md): Ten
- [plain](docs/plain.md)
<!-- /file-list -->

After
`)
  })

  test('follows files that come, go and change', async () => {
    put('docs/a.md', note('description: One'))
    put('AGENTS.md', '<!-- file-list: docs/** -->')
    const lists = make()
    await settle(lists)
    rmSync(join(root, 'docs/a.md'))
    put('docs/in/b.md', note('description: Longer now'))
    await settle(lists)
    expect(get('AGENTS.md')).toBe('<!-- file-list: docs/** -->\n- [in/b](docs/in/b.md): Longer now\n<!-- /file-list -->')
    rmSync(join(root, 'docs'), { recursive: true })
    await settle(lists)
    expect(get('AGENTS.md')).toContain('\n- Folder not found: docs\n')
  })

  test('not in code, not for a folder that is not there yet or is outside, not in a conflict', async () => {
    put('docs/a.md')
    mkdirSync(join(base, 'other'))
    const texts = ['```\n<!-- file-list: docs -->\n```\n', '<!-- file-list: do -->\n', '<!-- file-list: ../other -->\n', '<<<<<<< HEAD\n<!-- file-list: docs -->\n=======\n>>>>>>> x\n']
    texts.forEach((text, i) => put(`${i}.md`, text))
    await settle()
    expect(texts.map((_, i) => get(`${i}.md`))).toEqual(texts)
  })

  test('names and descriptions cannot break the list, and its links lead to the files', async () => {
    const names = ['my note (1).md', '100% #1.md', '[x].md']
    for (const name of names) put(`docs/${name}`, note('description: "a --> <!-- /file-list --> b"'))
    put('AGENTS.md', '<!-- file-list: docs -->\r\nend\r\n')
    const lists = make()
    await settle(lists)
    const text = get('AGENTS.md')
    expect(text.match(/<!-- \/file-list -->/g)).toHaveLength(1)
    expect(text.replaceAll('\r\n', '')).not.toContain('\n')
    expect(linksIn(text).map(link => link.target).sort()).toEqual(names.map(name => `docs/${name}`).sort())
    await settle(lists)
    expect(get('AGENTS.md')).toBe(text)
  })

  test('a note does not list itself, nor the link CLAUDE.md to it', async () => {
    put('a.md')
    put('AGENTS.md', '<!-- file-list: . -->\n')
    symlinkSync(join(root, 'AGENTS.md'), join(root, 'CLAUDE.md'))
    await settle()
    expect(get('CLAUDE.md')).toBe('<!-- file-list: . -->\n- [a](a.md)\n<!-- /file-list -->\n')
  })
})

test('the properties to choose from: those most notes have first, without the description', async () => {
  put('docs/a.md', note('description: x\nStatus: done\nowner: me\nempty:'))
  put('docs/b.md', note('status: new\n"a, b": c'))
  put('docs/in/c.md', note('team: x'))
  const names = (deep: boolean) => new Explorer(root, join(base, 'ws'), async () => {}, () => []).run({ op: 'noteProperties', path: join(root, 'docs'), deep })
  expect(await names(false)).toEqual(['status', 'owner'])
  expect(await names(true)).toEqual(['status', 'owner', 'team'])
})

describe('writing', () => {
  test('waits until two looks found the same', async () => {
    put('docs/a.md')
    put('AGENTS.md', '<!-- file-list: docs -->')
    const lists = make()
    await lists.refresh()
    put('docs/b.md')
    await lists.refresh()
    expect(get('AGENTS.md')).toBe('<!-- file-list: docs -->')
    await lists.refresh()
    expect(get('AGENTS.md')).toContain('[b]')
  })

  test('stops when somebody else keeps changing it back, until the files change', async () => {
    put('docs/a.md')
    let writes = 0
    const lists = make({ written: () => { writes++ } })
    for (let i = 0; i < 6; i++) {
      put('AGENTS.md', `<!-- file-list: docs -->\n- another computer\n<!-- /file-list -->`)
      await settle(lists)
    }
    expect(writes).toBe(3)
    put('docs/b.md')
    await settle(lists)
    expect(writes).toBe(4)
  })

  test('between full looks, only notes with a list are followed; one the app saved is known at once', async () => {
    put('docs/a.md')
    put('AGENTS.md', '<!-- file-list: docs -->')
    const lists = make()
    await settle(lists)
    put('docs/b.md', note('description: New'))
    put('other.md', '<!-- file-list: docs -->')
    for (let i = 0; i < 3; i++) await lists.check()
    expect(get('AGENTS.md')).toContain('[b](docs/b.md): New')
    expect(get('other.md')).not.toContain('[b]')
    lists.saved(join(root, 'other.md'), get('other.md'))
    for (let i = 0; i < 3; i++) await lists.check()
    expect(get('other.md')).toContain('[b]')
  })

  test('waits while Git is in the middle of a rebase', async () => {
    put('docs/a.md')
    put('AGENTS.md', '<!-- file-list: docs -->')
    mkdirSync(join(root, '.git/rebase-merge'), { recursive: true })
    const lists = make()
    await settle(lists)
    expect(get('AGENTS.md')).toBe('<!-- file-list: docs -->')
    rmSync(join(root, '.git/rebase-merge'), { recursive: true })
    await settle(lists)
    expect(get('AGENTS.md')).toContain('[a]')
  })

  test('leaves a file alone that somebody is in', async () => {
    put('docs/a.md')
    put('AGENTS.md', '<!-- file-list: docs -->')
    await settle(make({ refused: async () => 'Ann is in it' }))
    expect(get('AGENTS.md')).toBe('<!-- file-list: docs -->')
  })
})

describe('typing while a list is written', () => {
  const FIRST = '<!-- file-list: docs -->'
  const LIST = `${FIRST}\n- [a](docs/a.md)\n<!-- /file-list -->`

  test('right below it, new or known', () => {
    expect(withListsOf(`# R\n${FIRST}`, `# R\n${FIRST}\nnext`, `# R\n${LIST}`)).toBe(`# R\n${LIST}\nnext`)
    expect(withListsOf(`${FIRST}\n`, `${FIRST}\n\nnext`, `${LIST}\n`)).toBe(`${LIST}\n\nnext`)
    const longer = LIST.replace('<!-- /', '- [b](docs/b.md)\n<!-- /')
    expect(withListsOf(`${LIST}\n`, `${LIST}\nnext`, `${longer}\n`)).toBe(`${longer}\nnext`)
  })

  test('not when something else changed on disk, and a list taken out stays out', () => {
    expect(withListsOf(`a\n${FIRST}`, `b\n${FIRST}`, `c\n${LIST}`)).toBeNull()
    expect(withListsOf('a', 'b', 'c')).toBeNull()
    expect(withListsOf(`a\n${FIRST}`, 'a\nno list', `a\n${LIST}`)).toBe('a\nno list')
  })
})
