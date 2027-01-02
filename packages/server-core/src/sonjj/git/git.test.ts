import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import type { GitCommit, GitCommitFile, GitCommitNeeds, GitDiff, GitPending, GitRequest, GitSignIn, GitStatus } from '@craft-agent/shared/sonjj/files/types'
import { Explorer } from '../files/operations'
import { runGit, signInCommand } from './index'
import { inTime, wait } from './jobs'

let base: string
let root: string
let bin: string
/** The small model: what it was asked, and what it says */
let asked = ''
let answer = ''

const sh = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim()
const put = (name: string, text: string | Uint8Array) => {
  const path = join(root, name)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
  return path
}
const explorer = (folder: string) => new Explorer(folder, join(base, 'ws'), async path => renameSync(path, join(bin, path.split('/').at(-1)!)), () => [])
const run = <T = null>(request: Exclude<GitRequest, { op: 'gitWait' }>, folder = root) => runGit(folder, explorer(folder), request, async prompt => { asked = prompt; return answer }) as Promise<T>
const status = async (folder = root) => {
  const found = (await run<GitStatus | null>({ op: 'gitStatus' }, folder))!
  return { ...found, changes: Object.fromEntries(found.changes.map(change => [relative(folder, change.path), change.kind])) }
}
const saveAll = (message: string) => { sh('add', '-A'); sh('commit', '-qm', message) }

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'git-')))
  root = join(base, 'root')
  bin = join(base, 'bin')
  for (const folder of [root, bin, join(base, 'ws')]) mkdirSync(folder)
  sh('init', '-q', '-b', 'main')
  // No tidying up in the background, which would still be at it when the folder is removed
  for (const [key, value] of [['user.name', 't'], ['user.email', 't@t'], ['commit.gpgsign', 'false'], ['maintenance.auto', 'false'], ['gc.auto', '0']]) sh('config', key!, value!)
  put('a b.md', '\n  one\n\n')
  put('sub/ghi chú [1].md', 'two')
  put('gone.md', 'three')
  saveAll('first')
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

/** One of each kind of change */
function change() {
  put('a b.md', 'changed')
  put('sub/ghi chú [1].md', 'changed')
  rmSync(join(root, 'gone.md'))
  put('new/x.md', 'x')
  put('staged.md', 's')
  sh('add', 'staged.md', 'a b.md')
}
const CHANGED = { 'a b.md': 'modified', 'sub/ghi chú [1].md': 'modified', 'gone.md': 'deleted', 'new/x.md': 'new', 'staged.md': 'new' }

describe('status', () => {
  test('outside a repository: one can be made, but not of the home folder or what is around it', async () => {
    expect(await run<string>({ op: 'gitStatus' }, bin)).toBe('no-repository')
    for (const home of [bin, join(bin, 'me')]) {
      expect(await runGit(bin, explorer(bin), { op: 'gitStatus' }, async () => '', home)).toBeNull()
      await expect(runGit(bin, explorer(bin), { op: 'gitInit' }, async () => '', home)).rejects.toThrow('home')
    }
    writeFileSync(join(bin, 'a.md'), 'a')
    await run({ op: 'gitInit' }, bin)
    // Nothing to push before the first commit
    expect(await status(bin)).toEqual({ branch: 'main', ahead: null, behind: 0, push: null, merging: false, rebasing: false, changes: { 'a.md': 'new', '.gitignore': 'new' } } as never)
  })

  test('staged or not, with any name, and without writing to the repository', async () => {
    change()
    const index = statSync(join(root, '.git/index')).mtimeMs
    expect(await status()).toEqual({ branch: 'main', ahead: null, behind: 0, push: 'needs-remote', merging: false, rebasing: false, changes: CHANGED } as never)
    expect(statSync(join(root, '.git/index')).mtimeMs).toBe(index)
  })

  test('a file moved is one deleted and one new; one only taken out of the index is modified', async () => {
    sh('mv', 'gone.md', 'moved.md')
    sh('rm', '-q', '--cached', 'a b.md')
    expect((await status()).changes).toEqual({ 'gone.md': 'deleted', 'moved.md': 'new', 'a b.md': 'modified' })
  })

  test('in a folder of a larger repository, only what is in it', async () => {
    change()
    expect((await status(join(root, 'sub'))).changes).toEqual({ 'ghi chú [1].md': 'modified' })
  })

  test('not another repository in the folder', async () => {
    put('inner/x.md', 'x')
    execFileSync('git', ['init', '-q'], { cwd: join(root, 'inner') })
    put('a b.md', 'x')
    expect((await status()).changes).toEqual({ 'a b.md': 'modified' })
    await run({ op: 'gitCommit', message: 'x' })
    expect(sh('ls-files')).not.toContain('inner')
  })

  test('before the first commit', async () => {
    rmSync(join(root, '.git'), { recursive: true })
    sh('init', '-q', '-b', 'main')
    expect((await status()).changes['a b.md']).toBe('new')
  })
})

describe('a repository below the folder', () => {
  const inner = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: join(root, 'app'), encoding: 'utf8', stdio: 'pipe' }).trim()
  beforeEach(() => {
    put('app/src/a.ts', 'one')
    inner('init', '-q')
    // For the commits of the app: not every computer has a name for them
    inner('config', 'user.name', 't')
    inner('config', 'user.email', 't@t')
    inner('add', '-A')
    inner('commit', '-qm', 'inner first')
    put('app/src/a.ts', 'two')
  })

  test('its changes, asked for by a folder in it; null for a folder in none of its own', async () => {
    const ask = (folder: string) => run<GitStatus | null>({ op: 'gitStatus', folder: join(root, folder) })
    for (const folder of ['app', 'app/src']) expect((await ask(folder))?.changes).toEqual([{ path: join(root, 'app/src/a.ts'), kind: 'modified' }])
    for (const folder of ['', 'sub']) expect(await ask(folder)).toBeNull()
    await expect(ask('../bin')).rejects.toThrow('outside')
  })

  test('what changed in a file, against its own last commit; also when the folder of the file is gone', async () => {
    const path = join(root, 'app/src/a.ts')
    expect(await run<GitDiff>({ op: 'gitDiff', path })).toEqual({ original: 'one', modified: 'two' })
    rmSync(join(root, 'app/src'), { recursive: true })
    expect(await run<GitDiff>({ op: 'gitDiff', path })).toEqual({ original: 'one', modified: '' })
  })

  test('its changes committed or discarded, and nothing of the repository around it', async () => {
    const path = join(root, 'app/src/a.ts')
    const other = put('app/b.ts', 'new')
    put('a b.md', 'changed')
    await run({ op: 'gitCommitSome', message: 'x', paths: [path], folder: join(root, 'app/src') })
    expect(inner('log', '--format=%s')).toBe('x\ninner first')
    expect(inner('status', '--porcelain')).toBe('?? b.ts')
    await run({ op: 'gitDiscard', paths: [other], folder: join(root, 'app') })
    expect(inner('status', '--porcelain')).toBe('')
    expect(existsSync(join(bin, 'b.ts'))).toBe(true)
    expect(sh('log', '--format=%s')).toBe('first')
    await expect(run({ op: 'gitDiscard', paths: [join(root, 'a b.md')], folder: join(root, 'sub') })).rejects.toThrow('repository of its own')
    expect(readFileSync(join(root, 'a b.md'), 'utf8')).toBe('changed')
  })

  test('a link to it belongs to the repository the link is in', async () => {
    symlinkSync('app', join(root, 'link'))
    expect(await run<GitDiff>({ op: 'gitDiff', path: join(root, 'link') })).toEqual({ original: '', modified: 'app' })
  })

  test('its history, and an old version put back', async () => {
    const path = join(root, 'app/src/a.ts')
    const { commits } = await run<{ commits: GitCommit[] }>({ op: 'gitLog', path, limit: 9 })
    expect(commits.map(commit => [commit.title, commit.file?.path])).toEqual([['inner first', path]])
    const { id } = commits[0]!
    expect(await run<GitCommitFile[]>({ op: 'gitCommitFiles', id, path: join(root, 'app') })).toEqual([{ path, kind: 'new' }])
    expect(await run<GitDiff>({ op: 'gitCommitDiff', id, path })).toEqual({ original: '', modified: 'one' })
    await run({ op: 'gitRestore', id, path, to: path })
    expect(readFileSync(path, 'utf8')).toBe('one')
  })
})

describe('diff', () => {
  const diff = (name: string, folder = root) => run<GitDiff>({ op: 'gitDiff', path: join(folder, name) }, folder)

  test('the exact text of both sides', async () => {
    change()
    expect(await diff('a b.md')).toEqual({ original: '\n  one\n\n', modified: 'changed' })
    expect(await diff('gone.md')).toEqual({ original: 'three', modified: '' })
    expect(await diff('new/x.md')).toEqual({ original: '', modified: 'x' })
    expect(await diff('ghi chú [1].md', join(root, 'sub'))).toEqual({ original: 'two', modified: 'changed' })
  })

  test('where a link leads; nothing for a binary file', async () => {
    symlinkSync('sub', join(root, 'link'))
    expect(await diff('link')).toEqual({ original: '', modified: 'sub' })
    put('a.bin', new Uint8Array([1, 0, 2]))
    expect(await diff('a.bin')).toEqual({ unreadable: 'binary' })
  })

  test('nothing outside the folder', async () => {
    await expect(diff('../a b.md', join(root, 'sub'))).rejects.toThrow('Access denied')
  })
})

describe('history', () => {
  type Log = { commits: GitCommit[]; more: boolean }
  const history = (path = '', limit = 50, folder = root) => run<Log>({ op: 'gitLog', path: join(folder, path), limit }, folder)
  const NOTE = 'sub/ghi chú [1].md'

  test('of the folder: newest first, and whether there is more', async () => {
    put('a b.md', 'changed')
    saveAll('second')
    const { commits, more } = await history()
    expect(commits.map(({ title, author, file }) => [title, author, file])).toEqual([['second', 't', undefined], ['first', 't', undefined]])
    expect(Math.abs(Date.now() - commits[0]!.time)).toBeLessThan(60_000)
    expect(more).toBe(false)
    expect(await history('', 1)).toMatchObject({ commits: [{ title: 'second' }], more: true })
    expect((await history('sub')).commits.map(commit => commit.title)).toEqual(['first'])
  })

  test('nothing before the first commit', async () => {
    rmSync(join(root, '.git'), { recursive: true })
    sh('init', '-q', '-b', 'main')
    expect(await history()).toEqual({ commits: [], more: false })
  })

  test('a moved file is followed, with accents typed either way', async () => {
    mkdirSync(join(root, 'new'))
    renameSync(join(root, NOTE), join(root, 'new/mới.md'))
    saveAll('moved')
    const { commits } = await history('new/mới.md'.normalize(process.platform === 'darwin' ? 'NFD' : 'NFC'))
    expect(commits.map(({ title, file }) => [title, file])).toEqual([
      ['moved', { path: join(root, 'new/mới.md'), kind: 'modified', from: join(root, NOTE) }],
      ['first', { path: join(root, NOTE), kind: 'new' }],
    ])
    const { id, file } = commits[0]!
    expect(await run<GitDiff>({ op: 'gitCommitDiff', id, path: file!.path, from: file!.from })).toEqual({ original: 'two', modified: 'two' })
  })

  test('what a commit changed, also the first one, and only in the folder', async () => {
    change()
    saveAll('second')
    const [second, first] = (await history()).commits
    const files = await run<GitCommitFile[]>({ op: 'gitCommitFiles', id: second!.id, path: root })
    expect(Object.fromEntries(files.map((file): [string, string] => [relative(root, file.path), file.kind]))).toEqual(CHANGED)
    const sub = join(root, 'sub')
    expect(await run<GitCommitFile[]>({ op: 'gitCommitFiles', id: first!.id, path: sub }, sub)).toEqual([{ path: join(root, NOTE), kind: 'new' }])
    expect((await history('ghi chú [1].md', 50, sub)).commits.map(commit => commit.file!.path)).toEqual([join(root, NOTE), join(root, NOTE)])
    expect(await run<GitDiff>({ op: 'gitCommitDiff', id: second!.id, path: join(root, NOTE) })).toEqual({ original: 'two', modified: 'changed' })
    expect(await run<GitDiff>({ op: 'gitCommitDiff', id: first!.id, path: join(root, NOTE) })).toEqual({ original: '', modified: 'two' })
  })

  test('a conflict that was resolved is in the history of its file', async () => {
    sh('checkout', '-qb', 'other'); put('a b.md', 'theirs'); saveAll('theirs')
    sh('checkout', '-q', 'main'); put('a b.md', 'ours'); saveAll('ours')
    expect(() => sh('merge', 'other')).toThrow()
    put('a b.md', 'both')
    saveAll('merged')
    const { commits } = await history('a b.md')
    expect(commits.map(commit => commit.title).sort()).toEqual(['first', 'merged', 'ours', 'theirs'])
    expect(commits[0]!.file).toEqual({ path: join(root, 'a b.md'), kind: 'modified' })
  })

  test('puts an old version back; what was never committed goes to the trash', async () => {
    const [first] = (await history()).commits
    const path = join(root, NOTE)
    const restore = () => run({ op: 'gitRestore', id: first!.id, path, to: path })
    put(NOTE, 'committed')
    saveAll('second')
    await restore()
    expect(readFileSync(path, 'utf8')).toBe('two')
    expect(existsSync(join(bin, 'ghi chú [1].md'))).toBe(false)
    put(NOTE, 'typed')
    await restore()
    expect(readFileSync(path, 'utf8')).toBe('two')
    expect(readFileSync(join(bin, 'ghi chú [1].md'), 'utf8')).toBe('typed')
  })

  test('puts back a file with its folder from the commit that deleted it, still executable and byte for byte', async () => {
    const path = put('tools/run.sh', new Uint8Array([0, 255, 10]))
    chmodSync(path, 0o755)
    saveAll('tool')
    rmSync(join(root, 'tools'), { recursive: true })
    saveAll('gone')
    const { commits: [gone] } = await history('tools/run.sh')
    expect(gone!.file!.kind).toBe('deleted')
    await run({ op: 'gitRestore', id: gone!.id, path, to: path })
    expect([...readFileSync(path)]).toEqual([0, 255, 10])
    expect(statSync(path).mode & 0o111).not.toBe(0)
  })

  test('no files with secrets, nothing outside the folder, and only ids', async () => {
    put('.env', 'KEY=1')
    saveAll('secret')
    const id = (await history()).commits[0]!.id
    const env = join(root, '.env')
    await expect(run({ op: 'gitCommitDiff', id, path: env })).rejects.toThrow()
    await expect(run({ op: 'gitRestore', id, path: env, to: join(root, 'x.md') })).rejects.toThrow()
    await expect(run({ op: 'gitRestore', id, path: join(root, 'a b.md'), to: join(base, 'x.md') })).rejects.toThrow('Access denied')
    await expect(run({ op: 'gitCommitFiles', id: '--output=x', path: root })).rejects.toThrow('Not a commit')
  })
})

test('a rebase that stopped halfway is told, and nothing is committed in the middle of it', async () => {
  sh('checkout', '-qb', 'other'); put('a b.md', 'theirs'); saveAll('theirs')
  sh('checkout', '-q', 'main'); put('a b.md', 'ours'); saveAll('ours')
  expect(() => sh('rebase', 'other')).toThrow()
  expect(await status()).toMatchObject({ rebasing: true, merging: false })
  put('a b.md', 'both')
  await run({ op: 'gitResolve', path: join(root, 'a b.md') })
  await expect(run({ op: 'gitCommit', message: 'x' })).rejects.toThrow('Finish the rebase first')
})

describe('discard', () => {
  test('puts back what was committed, and new files in the trash', async () => {
    change()
    await run({ op: 'gitDiscard', paths: Object.keys(CHANGED).map(name => join(root, name)) })
    expect((await status()).changes).toEqual({})
    expect(readFileSync(join(root, 'sub/ghi chú [1].md'), 'utf8')).toBe('two')
    expect(readFileSync(join(root, 'gone.md'), 'utf8')).toBe('three')
    expect(readFileSync(join(bin, 'x.md'), 'utf8')).toBe('x')
    expect(existsSync(join(bin, 'staged.md'))).toBe(true)
  })

  test('leaves the others alone, also when a name looks like a pattern', async () => {
    put('*.md', 'star')
    saveAll('star')
    put('*.md', 'changed')
    put('a b.md', 'changed')
    await run({ op: 'gitDiscard', paths: [join(root, '*.md'), '/etc/hosts'] })
    expect((await status()).changes).toEqual({ 'a b.md': 'modified' })
  })

  test('a new file with secrets, along with the rest', async () => {
    put('.env', 'KEY=1')
    put('a b.md', 'changed')
    await run({ op: 'gitDiscard', paths: [join(root, '.env'), join(root, 'a b.md')] })
    expect((await status()).changes).toEqual({})
    expect(existsSync(join(bin, '.env'))).toBe(true)
  })

  test('a file staged before the first commit', async () => {
    rmSync(join(root, '.git'), { recursive: true })
    sh('init', '-q', '-b', 'main')
    sh('add', 'gone.md')
    await run({ op: 'gitDiscard', paths: [join(root, 'gone.md')] })
    expect((await status()).changes['gone.md']).toBeUndefined()
    expect(existsSync(join(bin, 'gone.md'))).toBe(true)
  })
})

describe('message', () => {
  test('from what changed, without a code fence around it', async () => {
    change()
    answer = '```\nUpdate notes\n\n- one\n```\n'
    expect(await run<string>({ op: 'gitMessage' })).toBe('Update notes\n\n- one')
    for (const part of ['deleted: gone.md', 'new: new/x.md', '-two\n', '+changed', '=== staged.md (new)\ns\n']) expect(asked).toContain(part)
  })

  test('nothing of files with secrets, and not all of a large one', async () => {
    put('.env', 'KEY=old')
    saveAll('env')
    put('.env', 'KEY=hunter2')
    put('sub/.env.local', 'KEY=hunter2')
    put('big.md', 'x'.repeat(100_000))
    await run({ op: 'gitMessage' })
    expect(asked).toContain('modified: .env')
    expect(asked).not.toContain('hunter2')
    expect(asked.length).toBeLessThan(5_000)
  })

  test('before the first commit; not without changes, nor when the model says nothing', async () => {
    await expect(run({ op: 'gitMessage' })).rejects.toThrow('Nothing to commit')
    put('a b.md', 'x')
    answer = ' '
    await expect(run({ op: 'gitMessage' })).rejects.toThrow('no text')
    answer = 'First'
    rmSync(join(root, '.git'), { recursive: true })
    sh('init', '-q', '-b', 'main')
    expect(await run<string>({ op: 'gitMessage' })).toBe('First')
  })
})

describe('commit', () => {
  test('every change, with the files listed in the message', async () => {
    change()
    await run({ op: 'gitCommit', message: 'vault backup: today' })
    expect((await status()).changes).toEqual({})
    const [title, blank, heading, ...files] = sh('log', '-1', '--format=%B').split('\n')
    expect([title, blank, heading]).toEqual(['vault backup: today', '', 'Affected files:'])
    expect(files.sort()).toEqual(Object.keys(CHANGED).sort())
  })

  test('only the folder, in a larger repository', async () => {
    change()
    await run({ op: 'gitCommit', message: 'sub' }, join(root, 'sub'))
    expect(sh('show', '--name-only', '--format=', '-z', 'HEAD').replaceAll('\0', '')).toBe('sub/ghi chú [1].md')
    expect((await status()).changes['staged.md']).toBe('new')
  })

  test('only some files, of any kind, and what else is staged stays so', async () => {
    change()
    sh('rm', '-q', '--cached', 'gone.md')
    const some = ['sub/ghi chú [1].md', 'gone.md', 'new/x.md']
    await run({ op: 'gitCommitSome', message: 'x', paths: some.map(name => join(root, name)) })
    expect(sh('show', '--name-only', '--format=', '-z', 'HEAD').split('\0').filter(Boolean).sort()).toEqual([...some].sort())
    expect(sh('log', '-1', '--format=%B').split('\n').slice(3).sort()).toEqual([...some].sort())
    expect((await status()).changes).toEqual({ 'a b.md': 'modified', 'staged.md': 'new' })
    expect(sh('diff', '--cached', '--name-only').split('\n')).toEqual(['a b.md', 'staged.md'])
    await expect(run({ op: 'gitCommitSome', message: 'x', paths: [join(root, 'gone.md')] })).rejects.toThrow('Nothing to commit')
  })

  test('what an agent already took out of the index', async () => {
    sh('rm', '-q', 'gone.md')
    sh('mv', 'a b.md', 'moved.md')
    await run({ op: 'gitCommit', message: 'x' })
    expect((await status()).changes).toEqual({})
    expect(sh('ls-files')).not.toContain('gone.md')
  })

  test('new files with secrets only when agreed to', async () => {
    put('sub/.env', 'KEY=1')
    put('a b.md', 'x')
    expect(await run<GitCommitNeeds>({ op: 'gitCommit', message: 'x' })).toEqual({ needs: 'secrets', paths: [join(root, 'sub/.env')] })
    expect(sh('log', '--format=%s')).toBe('first')
    expect(await run<GitCommitNeeds | null>({ op: 'gitCommit', message: 'x', withSecrets: true })).toBeNull()
    // Known to git from now on, so there is nothing left to warn about
    put('sub/.env', 'KEY=2')
    expect(await run<GitCommitNeeds | null>({ op: 'gitCommit', message: 'y' })).toBeNull()
  })

  test('asks who commits when git does not know', async () => {
    const before = process.env.GIT_CONFIG_GLOBAL
    process.env.GIT_CONFIG_GLOBAL = '/dev/null'
    try {
      sh('config', '--unset', 'user.name')
      sh('config', '--unset', 'user.email')
      put('a b.md', 'x')
      expect(await run<GitCommitNeeds>({ op: 'gitCommit', message: 'x' })).toEqual({ needs: 'author' })
      await expect(run({ op: 'gitCommit', message: 'x', author: 'Me' })).rejects.toThrow('Not a name')
      expect(await run<GitCommitNeeds | null>({ op: 'gitCommit', message: 'x', author: 'Me Too <me@example.com>' })).toBeNull()
      expect(sh('log', '-1', '--format=%an|%ae')).toBe('Me Too|me@example.com')
    } finally {
      if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL
      else process.env.GIT_CONFIG_GLOBAL = before
    }
  })

  test('not with nothing to commit, nor with conflicts', async () => {
    await expect(run({ op: 'gitCommit', message: 'x' })).rejects.toThrow('Nothing to commit')
    sh('checkout', '-qb', 'other')
    put('gone.md', 'theirs')
    saveAll('theirs')
    sh('checkout', '-q', 'main')
    put('gone.md', 'ours')
    saveAll('ours')
    expect(() => sh('merge', 'other')).toThrow()
    expect((await status()).changes).toEqual({ 'gone.md': 'conflict' })
    await expect(run({ op: 'gitCommit', message: 'x' })).rejects.toThrow('conflicts')
    // Resolved: the merge can be finished here
    put('gone.md', 'both')
    sh('add', 'gone.md')
    await run({ op: 'gitCommit', message: 'merged' })
    expect(sh('log', '-1', '--format=%P').split(' ')).toHaveLength(2)
  })
})

describe('ignore', () => {
  test('a new file, with any name, staged or not', async () => {
    writeFileSync(join(root, '.gitignore'), 'x')
    saveAll('ignore')
    for (const name of ['sub/a [1]*.md', '#b.md', 'c.md']) put(name, 'x')
    sh('add', 'c.md')
    for (const name of ['sub/a [1]*.md', '#b.md', 'c.md']) await run({ op: 'gitIgnore', path: join(root, name) })
    expect((await status()).changes).toEqual({ '.gitignore': 'modified' })
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toBe('x\n/sub/a \\[1\\]\\*.md\n/#b.md\n/c.md\n')
  })

  test('not one that git has', async () => {
    put('a b.md', 'x')
    await expect(run({ op: 'gitIgnore', path: join(root, 'a b.md') })).rejects.toThrow('Changed since')
  })
})

describe('pull', () => {
  let other: string
  const there = (...args: string[]) => execFileSync('git', ['-c', 'user.name=o', '-c', 'user.email=o@o', ...args], { cwd: other, stdio: 'pipe' })
  const theirs = (name: string, text: string | null) => {
    if (text === null) rmSync(join(other, name))
    else writeFileSync(join(other, name), text)
    there('add', '-A')
    there('commit', '-qm', 'theirs')
    there('push', '-q')
  }
  beforeEach(() => {
    const remote = join(base, 'remote.git')
    other = join(base, 'other')
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote])
    sh('remote', 'add', 'origin', remote)
    sh('push', '-qu', 'origin', 'main')
    execFileSync('git', ['clone', '-q', remote, other])
  })

  test('fetch only looks; pull gets it, next to what is not committed', async () => {
    theirs('gone.md', 'theirs')
    expect((await status()).behind).toBe(0)
    await run({ op: 'gitFetch' })
    expect((await status()).behind).toBe(1)
    put('a b.md', 'mine')
    await run({ op: 'gitPull' })
    expect(await status()).toMatchObject({ behind: 0, merging: false, changes: { 'a b.md': 'modified' } })
    expect(readFileSync(join(root, 'gone.md'), 'utf8')).toBe('theirs')
  })

  test('does not write over what is not committed', async () => {
    theirs('gone.md', 'theirs')
    put('gone.md', 'mine')
    await expect(run({ op: 'gitPull' })).rejects.toThrow('overwritten')
    expect(readFileSync(join(root, 'gone.md'), 'utf8')).toBe('mine')
  })

  test('a push that is behind says so; pulled, it goes through, also with rebase in the settings', async () => {
    sh('config', 'pull.rebase', 'true')
    sh('config', 'pull.ff', 'only')
    theirs('gone.md', 'theirs')
    put('a b.md', 'mine')
    saveAll('mine')
    expect(await run<string>({ op: 'gitPush' })).toBe('behind')
    expect(await status()).toMatchObject({ ahead: 1, behind: 1 })
    await run({ op: 'gitPull' })
    expect(await run({ op: 'gitPush' })).toBeNull()
    expect(await status()).toMatchObject({ ahead: 0, behind: 0 })
  })

  test('conflicts: resolved here and committed, or the merge given up', async () => {
    theirs('gone.md', 'theirs\n')
    put('gone.md', 'mine\n')
    saveAll('mine')
    const file = join(root, 'gone.md')
    await run({ op: 'gitPull' })
    expect(await status()).toMatchObject({ merging: true, changes: { 'gone.md': 'conflict' } })
    await expect(run({ op: 'gitPull' })).rejects.toThrow('Finish the merge')
    await expect(run({ op: 'gitResolve', path: file })).rejects.toThrow('Both versions')
    await run({ op: 'gitAbortMerge' })
    expect(await status()).toMatchObject({ merging: false, changes: {} })
    expect(readFileSync(file, 'utf8')).toBe('mine\n')

    await run({ op: 'gitPull' })
    // Kept as it was here: nothing changes, but the merge has to be committed
    put('gone.md', 'mine\n')
    await run({ op: 'gitResolve', path: file })
    expect(await status()).toMatchObject({ merging: true, changes: {} })
    await run({ op: 'gitCommit', message: 'merged' })
    expect(await status()).toMatchObject({ merging: false, ahead: 2, behind: 0 })
  })

  test('a file deleted here and changed there: discarding keeps it deleted', async () => {
    theirs('gone.md', 'theirs')
    rmSync(join(root, 'gone.md'))
    saveAll('mine')
    await run({ op: 'gitPull' })
    expect((await status()).changes).toEqual({ 'gone.md': 'conflict' })
    await run({ op: 'gitDiscard', paths: [join(root, 'gone.md')] })
    expect((await status()).changes).toEqual({})
    expect(existsSync(join(bin, 'gone.md'))).toBe(true)
  })

  test('a merge is committed from a folder of the repository too', async () => {
    const name = 'sub/ghi chú [1].md'
    theirs(name, 'theirs')
    put(name, 'mine')
    saveAll('mine')
    const sub = join(root, 'sub')
    await run({ op: 'gitPull' }, sub)
    put(name, 'both')
    await run({ op: 'gitResolve', path: join(root, name) }, sub)
    await run({ op: 'gitCommit', message: 'merged' }, sub)
    expect(sh('log', '-1', '--format=%P').split(' ')).toHaveLength(2)
  })
})

test('how to sign in depends on where the repository is', () => {
  const github = 'gh auth login && gh auth setup-git'
  expect(signInCommand('https://github.com/a/b.git')).toBe(github)
  expect(signInCommand('https://me:token@github.com/a/b.git')).toBe(github)
  expect(signInCommand('git@github.com:a/b.git')).toBe('ssh -T git@github.com')
  expect(signInCommand('ssh://git@host.test:2222/a.git')).toBe('ssh -T -p 2222 git@host.test')
  expect(signInCommand("https://me:token@host.test/a'b.git")).toBe("git ls-remote 'https://host.test/a'\\''b.git'")
})

test('push: sets the branch up the first time, and says why when it is refused', async () => {
  const remote = join(base, 'remote.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote])
  await expect(run({ op: 'gitPush' })).rejects.toThrow('origin')
  sh('remote', 'add', 'origin', remote)
  expect((await status()).push).toBe('ready')
  await run({ op: 'gitPush' })
  expect(await status()).toMatchObject({ ahead: 0, behind: 0, push: null })
  put('a b.md', 'more')
  saveAll('more')
  expect((await status()).ahead).toBe(1)
  await run({ op: 'gitPush' })
  expect((await status()).ahead).toBe(0)

  sh('commit', '-q', '--amend', '-m', 'other')
  expect(await run<string>({ op: 'gitPush' })).toBe('behind')
})

describe('the first push, with an address', () => {
  const push = (remote: string) => run<GitSignIn | null>({ op: 'gitPush', remote })

  test('kept once it worked', async () => {
    const remote = join(base, 'remote.git')
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote])
    // Stands for a server that can be reached
    sh('config', `url.${remote}.insteadOf`, 'https://example.test/a.git')
    expect(await push('https://example.test/a.git')).toBeNull()
    expect(sh('config', 'remote.origin.url')).toBe('https://example.test/a.git')
    expect((await status()).ahead).toBe(0)
  })

  test('not kept when it failed, so another can be given', async () => {
    await expect(push('https://127.0.0.1:1/a.git')).rejects.toThrow()
    expect(sh('remote')).toBe('')
    expect((await status()).push).toBe('needs-remote')
  })

  test('says so when the computer is not signed in', async () => {
    const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="x"' } }) })
    sh('config', 'credential.helper', '')
    expect(await push(`http://127.0.0.1:${server.port}/a.git`)).toMatchObject({ computer: expect.any(String), said: expect.stringContaining('could not read Username') })
    server.stop(true)
  })

  test('only a web or SSH address', async () => {
    for (const remote of ['ext::sh -c id', '--upload-pack=id', '/some/folder']) await expect(push(remote)).rejects.toThrow('Not the address')
    expect(sh('remote')).toBe('')
  })
})

describe('what takes long', () => {
  const later = <T>(value: T, ms: number) => new Promise<T>(resolve => setTimeout(() => resolve(value), ms))

  test('is answered at once when done in time, null too', async () => {
    expect(await inTime(Promise.resolve(null), 50)).toBeNull()
    await expect(inTime(Promise.reject(new Error('no')), 50)).rejects.toThrow('no')
  })

  test('can be asked for again until it is done', async () => {
    const { pending } = await inTime(later('done', 60), 10) as GitPending
    expect(await wait(pending, 10)).toEqual({ pending })
    expect(await wait(pending, 500)).toBe('done')
    await expect(wait(pending)).rejects.toThrow('no longer')
  })

  test('tells a failure that came late', async () => {
    const { pending } = await inTime(later(null, 40).then(() => { throw new Error('rejected') }), 10) as GitPending
    await later(null, 60)
    await expect(wait(pending, 10)).rejects.toThrow('rejected')
  })
})
