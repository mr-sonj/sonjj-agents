import { describe, expect, test } from 'bun:test'
import type { FilesApi } from '../files/api'
import { FilesStore } from '../files/store'
import { readDiffs } from './read-diffs'
import { gitStore, keyOf, marksOf, UnsavedError } from './store'

describe('marksOf', () => {
  test('folders take the strongest change in them, up to the top', () => {
    const marks = marksOf([
      { path: '/r/a/new.md', kind: 'new' },
      { path: '/r/a/b/gone.md', kind: 'deleted' },
      { path: '/r/c/new.md', kind: 'new' },
    ])
    expect(Object.fromEntries(marks)).toEqual({
      '/r/a/new.md': 'new', '/r/a/b/gone.md': 'deleted', '/r/c/new.md': 'new',
      '/r/a/b': 'modified', '/r/a': 'modified', '/r/c': 'new', '/r': 'modified',
    })
  })

  test('finds a name with its accents apart from the letters', () => {
    const [together, apart] = ['NFC', 'NFD'].map(form => '/r/ghi chú/mới.md'.normalize(form))
    expect(marksOf([{ path: together!, kind: 'new' }]).get(keyOf(apart!))).toBe('new')
  })

  test('on a Windows server too', () => {
    expect(marksOf([{ path: 'C:\\r\\a\\x.md', kind: 'conflict' }]).get('C:\\r\\a')).toBe('conflict')
  })
})

describe('GitStore', () => {
  const setUp = (answer: (op: string, request: any) => unknown) => {
    const asked: string[] = []
    const files = new FilesStore((async (op: string, request: any) => {
      asked.push(op)
      return answer(op, request)
    }) as unknown as FilesApi)
    return { asked, files, git: gitStore(files) }
  }
  const status = (path: string) => ({ branch: 'main', ahead: 0, behind: 0, changes: [{ path, kind: 'new' }] })

  test('a repository in the folder of the chat has its colors too, until another chat is open', async () => {
    const { git } = setUp((_op, { folder }) => folder === undefined ? status('/r/a.md') : folder === '/r/app' ? status('/r/app/b.ts') : null)
    await git.load()
    git.setFolder('/r/app')
    await Bun.sleep(0)
    expect([git.state.marks.get('/r/a.md'), git.state.marks.get('/r/app/b.ts')]).toEqual(['new', 'new'])
    expect(git.state.inside?.folder).toBe('/r/app')
    await git.load()
    expect(git.state.marks.has('/r/app/b.ts')).toBe(true)
    git.setFolder('/r/plain')
    await Bun.sleep(0)
    expect([git.state.marks.has('/r/a.md'), git.state.marks.has('/r/app'), git.state.inside]).toEqual([true, false, null])
  })

  test('the changes of a file, or of all in a folder, also in a repository of its own', async () => {
    const { git } = setUp((_op, { folder }) => folder === undefined ? status('/r/sub/e\u0301.md') : status('/r/app/b.ts'))
    git.setFolder('/r/app')
    await git.load()
    const paths = (path: string) => git.changesAt(path).map(change => change.path)
    expect(paths('/r/sub/\u00e9.md')).toEqual(['/r/sub/e\u0301.md'])
    expect(paths('/r/app')).toEqual(['/r/app/b.ts'])
    expect(paths('/r')).toEqual(['/r/sub/e\u0301.md', '/r/app/b.ts'])
    expect(paths('/r/su')).toEqual([])
    expect(git.changedFilesAt('/r/app/b.ts')).toEqual([{ paths: ['/r/app/b.ts'], folder: '/r/app' }])
    expect(git.changedFilesAt('/r')).toEqual([{ paths: ['/r/sub/e\u0301.md'] }, { paths: ['/r/app/b.ts'], folder: '/r/app' }])
  })

  test('an answer that comes late does not replace a newer one', async () => {
    const answers: ((value: unknown) => void)[] = []
    const { git } = setUp(() => new Promise(resolve => answers.push(resolve)))
    const loads = [git.load(), git.load()]
    answers[1]!(status('/new'))
    answers[0]!(status('/old'))
    await Promise.all(loads)
    expect([...git.state.marks.keys()]).toContain('/new')
    expect(git.state.marks.has('/old')).toBe(false)
  })

  test('commits what is typed in open files, and looks again', async () => {
    const { asked, files, git } = setUp(op =>
      op === 'read' ? { text: 'a', version: '1' } : op === 'write' ? { version: '2' } : op === 'stat' ? ['2'] : op === 'gitStatus' ? status('/a') : null)
    await files.open('/a.md')
    files.state.tabs[0]!.edit('ab')
    asked.length = 0
    await git.commit('x')
    expect(asked.slice(0, 2)).toEqual(['write', 'gitCommit'])
    expect(asked).toContain('gitStatus')
    expect(files.state.saves).toBe(1)
  })

  test('does not commit without what is typed in a file that cannot be saved', async () => {
    const { asked, files, git } = setUp(op =>
      op === 'read' ? { text: 'a', version: '1' } : op === 'write' ? { conflict: true } : op === 'stat' ? ['2'] : op === 'gitStatus' ? status('/a') : null)
    await files.open('/a.md')
    files.state.tabs[0]!.edit('ab')
    await expect(git.commit('x')).rejects.toBeInstanceOf(UnsavedError)
    await expect(git.restore('1', '/a.md', '/a.md')).rejects.toBeInstanceOf(UnsavedError)
    expect(asked).not.toContain('gitCommit')
    expect(git.state.busy).toBe(false)
    // Another file has nothing to do with it
    await git.restore('1', '/b.md', '/b.md')
    await git.commit('x', {}, { paths: ['/b.md'] })
    expect(asked).toContain('gitCommitSome')
    await expect(git.commit('x', {}, { paths: ['/a.md'] })).rejects.toBeInstanceOf(UnsavedError)
    expect(asked).toContain('gitRestore')
  })

  test('a server from before Git shows nothing', async () => {
    const { git } = setUp(() => { throw new Error('Unknown file operation: gitStatus') })
    await git.load()
    expect(git.state).toMatchObject({ status: null, error: null })
  })

  test('a failure is told, and does not leave it busy', async () => {
    const { git } = setUp(op => { if (op === 'gitPush') throw new Error('rejected'); return op === 'gitStatus' ? status('/a') : null })
    await expect(git.push()).rejects.toThrow('rejected')
    expect(git.state.busy).toBe(false)
  })
})

test('readDiffs: in order, without what cannot be shown, and not too much', async () => {
  const api = (async (_op: string, { path }: { path: string }) => {
    if (path === '/.env') throw new Error('Access denied')
    if (path === '/a.png') return { unreadable: 'binary' }
    return { original: '', modified: path === '/huge' ? 'x'.repeat(2_000_000) : path }
  }) as unknown as FilesApi
  const of = (paths: string[]) => readDiffs(api, paths.map(path => ({ path, kind: 'modified' }))).then(found => found.map(file => file.path))
  expect(await of(['/a', '/.env', '/huge', '/a.png', '/b'])).toEqual(['/a', '/b'])
  expect(await of(Array.from({ length: 80 }, (_, i) => `/${i}`))).toHaveLength(50)
})
