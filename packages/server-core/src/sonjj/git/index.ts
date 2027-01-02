/** Git for the workspace's folder: what changed since the last commit, and undoing, committing and pushing it. */

import { access, chmod, lstat, mkdir, mkdtemp, readFile, readlink, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, hostname, tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import type { FileContent, GitChange, GitCommitNeeds, GitDiff, GitRequest, GitResult, GitSignIn, GitStatus } from '@craft-agent/shared/sonjj/files/types'
import type { Explorer } from '../files/operations'
import { isWithin } from '../shared/trash'
import { commitDiff, commitFiles, log, versionOf } from './history'
import { type Complete, writeMessage } from './message'
import { git, NOT_INSTALLED, textAt } from './run'

/** For the network, and for a commit: the repository may have checks of its own that run first */
const LONG_TIMEOUT_MS = 15 * 60_000
const FROM_INPUT = ['--pathspec-from-file=-', '--pathspec-file-nul']

interface Change extends GitChange {
  staged: boolean
  /** Deleted from the index too: git has nothing left to add */
  gone: boolean
  /** Not in the last commit, so there is nothing to put back */
  added: boolean
}

interface Status extends GitStatus {
  changes: Change[]
  /** From the top of the repository to the folder; empty at the top */
  prefix: string
}

/** Null when the folder is not in a repository. */
async function status(root: string): Promise<Status | null> {
  const place = await git(root, ['rev-parse', '--show-prefix', '--git-path', 'MERGE_HEAD', '--git-path', 'rebase-merge', '--git-path', 'rebase-apply']).then(out => String(out).split('\n'), (error: Error) => {
    if (error.message.includes('not a git repository')) return null
    throw error
  })
  if (!place) return null
  const prefix = place[0]!
  const [merging, ...rebases] = await Promise.all(place.slice(1, 4).map(path => exists(resolve(root, path))))
  // Without the lock nothing is written, so looking never gets in the way of an agent's git, or of a synced folder
  const out = String(await git(root, ['--no-optional-locks', 'status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--no-renames', '--', '.']))

  let hasCommits = true
  const found = { branch: null as string | null, ahead: null as number | null, behind: 0 }
  const changes = new Map<string, Change>()
  for (const line of out.split('\0')) {
    const [type, ...fields] = line.split(' ')
    if (type === '#') {
      if (fields[0] === 'branch.oid') hasCommits = fields[1] !== '(initial)'
      if (fields[0] === 'branch.head' && fields[1] !== '(detached)') found.branch = fields[1]!
      if (fields[0] === 'branch.ab') [found.ahead, found.behind] = [Math.abs(Number(fields[1])), Math.abs(Number(fields[2]))]
      continue
    }
    // Fields before the path, which may have spaces in it
    const before = { '?': 0, '1': 7, u: 9 }[type!]
    if (before === undefined) continue
    const name = fields.slice(before).join(' ').slice(prefix.length)
    // Another repository in the folder: it keeps its own changes, this one would only note that it is there
    if (type === '?' && name.endsWith('/')) continue
    const path = join(root, name)
    const state = fields[0]!
    // Removed from the index only: listed as deleted, then again as untracked
    const kind = type === 'u' ? 'conflict' : type === '?' ? (changes.has(path) ? 'modified' : 'new')
      : state[0] === 'A' ? 'new' : state.includes('D') ? 'deleted' : 'modified'
    // For a conflict, the third field after the state is what this side had
    const added = kind === 'new' || (type === 'u' && fields[3] === '000000')
    changes.set(path, { path, kind, staged: type !== '?', gone: kind === 'deleted' && state[0] === 'D', added })
  }
  const { branch, ahead } = found
  const push = !hasCommits || !branch || ahead === 0 ? null : ahead !== null || await hasOrigin(root) ? 'ready' : 'needs-remote'
  return { ...found, push, merging: merging!, rebasing: rebases.includes(true), prefix, changes: [...changes.values()] }
}

const exists = (path: string) => access(path).then(() => true, () => false)

const hasOrigin = async (root: string) => String(await git(root, ['remote'])).split('\n').includes('origin')

async function diff(root: string, explorer: Explorer, path: string): Promise<GitDiff> {
  const file = await explorer.allowed(path)
  // From the folder it is in: a link to another repository is not in that one
  root = await repositoryBelow(root, dirname(file)) ?? root
  const committed = `HEAD:./${relative(root, file).replaceAll('\\', '/')}`
  const original = await textAt(root, committed)
  if (typeof original !== 'string') return original

  const stats = await lstat(file).catch(() => null)
  if (!stats) return { original, modified: '' }
  // Git keeps where a link leads, not what is there
  if (stats.isSymbolicLink()) return { original, modified: await readlink(file) }
  if (stats.isDirectory()) return { unreadable: 'folder' }
  const now = await explorer.run({ op: 'read', path: file }) as FileContent
  return 'text' in now ? { original, modified: now.text } : now
}

async function discard(root: string, explorer: Explorer, paths: string[]): Promise<null> {
  const asked = new Set(paths)
  // Looked at again: what was new may have been committed since
  const changes = (await status(root))?.changes.filter(change => asked.has(change.path)) ?? []
  const added = changes.filter(change => change.added)
  const staged = added.filter(change => change.staged)
  if (staged.length > 0) await git(root, ['reset', '-q', ...FROM_INPUT], namesOf(root, staged))
  for (const { path } of added) {
    if (await lstat(path).catch(() => null)) await explorer.trash(path, true)
  }
  const known = changes.filter(change => !change.added)
  if (known.length > 0) await git(root, ['checkout', '-q', 'HEAD', ...FROM_INPUT], namesOf(root, known))
  return null
}

const namesOf = (root: string, changes: GitChange[]) => changes.map(change => relative(root, change.path)).join('\0')

/** A change git has right now; what the app shows may be old. */
async function changeAt(root: string, path: string, kind: GitChange['kind']): Promise<Change> {
  const change = (await status(root))?.changes.find(change => change.path === path && change.kind === kind)
  if (!change) throw new Error(`Changed since: ${relative(root, path)}`)
  return change
}

async function restore(root: string, explorer: Explorer, { id, path, to }: { id: string; path: string; to: string }): Promise<null> {
  const target = await explorer.allowed(to)
  const version = await versionOf(root, id, await explorer.allowed(path))
  const stats = await lstat(target).catch(() => null)
  if (stats && !stats.isFile()) throw new Error('Not a file')
  if (stats) {
    // What no commit has would be lost
    const name = relative(root, target).replaceAll('\\', '/')
    const [now, committed] = await Promise.all([
      git(root, ['hash-object', '--', name]).then(String),
      git(root, ['rev-parse', '-q', '--verify', `HEAD:./${name}`]).then(String, () => null),
    ])
    if (now !== committed) await explorer.trash(target)
  }
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, version.bytes)
  if (version.executable) await chmod(target, 0o755)
  return null
}

async function markResolved(root: string, path: string): Promise<null> {
  const change = await changeAt(root, path, 'conflict')
  const text = await readFile(path, 'utf8').catch(() => '')
  if (/^<{7} /m.test(text) && /^>{7} /m.test(text)) throw new Error('Both versions are still in the file, between <<<<<<< and >>>>>>>')
  await git(root, ['add', '-A', ...FROM_INPUT], namesOf(root, [change]))
  return null
}

async function ignore(root: string, path: string): Promise<null> {
  const change = await changeAt(root, path, 'new')
  const list = join(root, '.gitignore')
  const known = await readFile(list, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return ''
    throw error
  })
  const name = relative(root, path).replaceAll('\\', '/').replace(/[*?[\]]/g, '\\$&').replace(/ $/, '\\ ')
  await writeFile(list, `${known}${known && !known.endsWith('\n') ? '\n' : ''}/${name}\n`)
  // What is staged would be committed all the same
  if (change.staged) await git(root, ['reset', '-q', ...FROM_INPUT], namesOf(root, [change]))
  return null
}

async function message(root: string, explorer: Explorer, complete: Complete): Promise<string> {
  const changes = (await status(root))?.changes ?? []
  if (changes.length === 0) throw new Error('Nothing to commit')
  const diffOf = async (path: string) => String(await git(root, ['diff', '--no-ext-diff', '--no-color', '-U1', 'HEAD', '--', relative(root, path)]))
  return writeMessage(root, explorer, changes, diffOf, complete)
}

const NO_AUTHOR = /tell me who you are|no (name|email) was given/i

async function commit(root: string, explorer: Explorer, { message, paths, withSecrets, author }: { message: string; paths?: string[]; withSecrets?: boolean; author?: string }): Promise<GitCommitNeeds | null> {
  const found = await status(root)
  if (!found) throw new Error('Nothing to commit')
  const { prefix, merging, rebasing } = found
  if (rebasing) throw new Error('Finish the rebase first')
  if (paths && merging) throw new Error('Finish the merge first')
  const asked = paths && new Set(paths)
  const changes = asked ? found.changes.filter(change => asked.has(change.path)) : found.changes
  if (changes.some(change => change.kind === 'conflict')) throw new Error('Resolve the conflicts first')
  // A merge that changes nothing still has to be committed to be over
  if (changes.length === 0 && !merging) throw new Error('Nothing to commit')
  if (!withSecrets) {
    const added = changes.filter(change => change.kind === 'new')
    const isSecret = await Promise.all(added.map(change => explorer.allowed(change.path).then(() => false, () => true)))
    const paths = added.filter((_, i) => isSecret[i]).map(change => change.path)
    if (paths.length > 0) return { needs: 'secrets', paths }
  }
  if (author) {
    const [, name, email] = /^\s*([^<>]*[^<>\s])\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(author) ?? []
    if (!name || !email) throw new Error(`Not a name and an address: ${author}`)
    await git(root, ['config', 'user.name', name])
    await git(root, ['config', 'user.email', email])
  }
  // Only what was looked at above
  const toAdd = changes.filter(change => !change.gone)
  if (toAdd.length > 0) await git(root, ['add', '-A', ...FROM_INPUT], namesOf(root, toAdd))
  const files = changes.map(change => relative(root, change.path)).join('\n')
  // In a larger repository only this folder, but a merge is always committed whole. Git would make up an author from the computer's name.
  const args = ['-c', 'user.useConfigOnly=true', 'commit', '-q', '-F']
  const text = files ? `${message}\n\nAffected files:\n${files}\n` : message
  try {
    if (!paths) {
      await git(root, [...args, '-', ...(prefix && !merging ? ['--', '.'] : [])], text, LONG_TIMEOUT_MS)
      return null
    }
    // Both the message and the names may be too long for the command, and only one of them can be the input
    const folder = await mkdtemp(join(tmpdir(), 'commit-'))
    try {
      await writeFile(join(folder, 'message'), text)
      // Only these: what else is staged stays so
      await git(root, [...args, join(folder, 'message'), '--only', ...FROM_INPUT], namesOf(root, changes), LONG_TIMEOUT_MS)
      return null
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  } catch (error) {
    if (NO_AUTHOR.test((error as Error).message)) return { needs: 'author' }
    throw error
  }
}

/** Not in the home folder, or around it: git would go through everything on the computer. */
const canInit = (root: string, home: string) => !isWithin(home, root)

async function init(root: string, home: string): Promise<null> {
  if (!canInit(root, home)) throw new Error('Not in the home folder')
  // Someone else may have made one meanwhile
  if (await status(root)) return null
  await git(root, ['init', '-q', '-b', 'main'])
  // One that is there is the user's
  await writeFile(join(root, '.gitignore'), IGNORED, { flag: 'wx' }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error
  })
  return null
}

/** What nobody wants in a repository, for a new one */
const IGNORED = '.DS_Store\nnode_modules/\n.env\n.env.*\n!.env.example\n'

/** A web or SSH address. Git takes others too, some of which run a command. */
const REMOTE = /^(https?:\/\/|ssh:\/\/|[\w.-]+@[\w.-]+:)[^\s]+$/

const REFUSED = /authentication failed|could not read (username|password)|terminal prompts disabled|permission denied|repository not found|host key verification failed|returned error: 40[13]/i

/** What to run in a terminal to be let in to this address, or to be told what is missing. */
export function signInCommand(address: string): string {
  if (/^https?:\/\/([^/@]*@)?github\.com\//.test(address)) return 'gh auth login && gh auth setup-git'
  const [, host, port] = /^ssh:\/\/([\w.-]+@[\w.-]+)(?::(\d+))?\//.exec(address) ?? /^([\w.-]+@[\w.-]+):/.exec(address) ?? []
  if (host) return `ssh -T ${port ? `-p ${port} ` : ''}${host}`
  // Asks for the name and password; those in the address are not for the screen
  return `git ls-remote '${address.replace(/\/\/[^/@]*@/, '//').replaceAll("'", "'\\''")}'`
}

/** Runs what needs the remote; not being let in is an answer, not a failure. */
async function online(root: string, args: string[]): Promise<GitSignIn | null> {
  try {
    await git(root, args, '', LONG_TIMEOUT_MS)
    return null
  } catch (error) {
    const said = (error as Error).message
    if (!REFUSED.test(said)) throw error
    const address = String(await git(root, ['ls-remote', '--get-url'])).trim()
    return { computer: hostname().replace(/\.local$/, ''), command: signInCommand(address), said }
  }
}

async function push(root: string, remote?: string): Promise<GitSignIn | 'behind' | null> {
  const isNew = (await status(root))?.ahead === null
  const adds = !!remote && !await hasOrigin(root)
  if (adds) {
    if (!REMOTE.test(remote)) throw new Error(`Not the address of a repository: ${remote}`)
    await git(root, ['remote', 'add', 'origin', remote])
  }
  let worked = false
  try {
    const refused = await online(root, isNew ? ['push', '-q', '-u', 'origin', 'HEAD'] : ['push', '-q'])
    worked = !refused
    return refused
  } catch (error) {
    // Without a branch to pull from, or when it is the address that is wrong, pulling is no way out
    if (isNew || !/\[rejected\].*\((fetch first|non-fast-forward)\)/.test((error as Error).message)) throw error
    // For the number of commits to show
    return await online(root, ['fetch', '-q']) ?? 'behind'
  } finally {
    // Asked again next time: the address may be what is wrong
    if (adds && !worked) await git(root, ['remote', 'remove', 'origin'])
  }
}

async function pull(root: string): Promise<GitSignIn | null> {
  if ((await status(root))?.merging) throw new Error('Finish the merge first')
  try {
    // Merged whatever the settings say: a rebase that stops halfway cannot be finished here
    return await online(root, ['pull', '-q', '--no-rebase', '--ff', '--no-edit'])
  } catch (error) {
    if ((await status(root))?.merging) return null
    throw error
  }
}

/** The top of the repository a path is in, when that is one of its own below the root; else null. Spelled as the path is. */
async function repositoryBelow(root: string, path: string): Promise<string | null> {
  let folder = path
  // A file, or one that is gone
  while (folder !== root && isWithin(folder, root) && !(await stat(folder).catch(() => null))?.isDirectory()) folder = dirname(folder)
  if (folder === root || !isWithin(folder, root)) return null
  const up = await git(folder, ['rev-parse', '--show-cdup']).then(String, () => null)
  if (up === null) return null
  const top = resolve(folder, up.trim())
  // Above the root or the root itself: not one of its own
  return top !== root && isWithin(top, root) ? top : null
}

/** Where to run git for changes the app was told about with this folder. */
async function repositoryOf(root: string, explorer: Explorer, folder: string | undefined): Promise<string> {
  if (folder === undefined) return root
  const inside = await explorer.allowed(folder)
  if (!await repositoryBelow(root, inside)) throw new Error(`Not in a repository of its own: ${relative(root, inside)}`)
  return inside
}

export async function runGit(root: string, explorer: Explorer, request: Exclude<GitRequest, { op: 'gitWait' }>, complete: Complete, home = homedir()): Promise<GitResult> {
  // Earlier commits are looked for in the repository that has them
  if (request.op === 'gitLog' || request.op === 'gitCommitFiles' || request.op === 'gitCommitDiff' || request.op === 'gitRestore') {
    root = await repositoryBelow(root, await explorer.allowed(request.path)) ?? root
  }
  switch (request.op) {
    case 'gitStatus': {
      if (request.folder !== undefined) {
        const folder = await explorer.allowed(request.folder)
        if (!await repositoryBelow(root, folder)) return null
        root = folder
      }
      const found = await status(root).catch((error: Error) => {
        if (error.message === NOT_INSTALLED) return undefined
        throw error
      })
      if (!found) return found === null && canInit(root, home) ? 'no-repository' : null
      const { branch, ahead, behind, push, merging, rebasing, changes } = found
      return { branch, ahead, behind, push, merging, rebasing, changes: changes.map(({ path, kind }) => ({ path, kind })) }
    }
    case 'gitDiff': return diff(root, explorer, request.path)
    case 'gitDiscard': return discard(await repositoryOf(root, explorer, request.folder), explorer, request.paths)
    case 'gitMessage': return message(root, explorer, complete)
    case 'gitCommit': return commit(root, explorer, request)
    case 'gitCommitSome': return commit(await repositoryOf(root, explorer, request.folder), explorer, request)
    case 'gitResolve': return markResolved(root, request.path)
    case 'gitIgnore': return ignore(root, request.path)
    case 'gitFetch': return online(root, ['fetch', '-q'])
    case 'gitPull': return pull(root)
    case 'gitAbortMerge': return git(root, ['merge', '--abort']).then(() => null)
    case 'gitLog': return log(root, explorer, request)
    case 'gitCommitFiles': return commitFiles(root, explorer, request)
    case 'gitCommitDiff': return commitDiff(root, explorer, request)
    case 'gitRestore': return restore(root, explorer, request)
    case 'gitInit': return init(root, home)
    case 'gitPush': return push(root, request.remote)
  }
}

export const isGitRequest = (request: { op: string }): request is GitRequest => request.op.startsWith('git')
