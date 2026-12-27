/** Earlier commits: what they changed, and files as they left them. */

import { lstat } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { GitCommit, GitCommitFile, GitDiff } from '@craft-agent/shared/sonjj/files/types'
import type { Explorer } from '../files/operations'
import { isWithin } from '../shared/trash'
import { git, textAt } from './run'

const MAX_COMMITS = 1000

const KINDS: Record<string, GitCommitFile['kind']> = { A: 'new', C: 'new', D: 'deleted' }

/** As git tells it with `--name-status -z`: a letter, then the name, or for a moved file the old one and the new one. */
function filesIn(told: string, top: string): GitCommitFile[] {
  const fields = told.split('\0').map(field => field.replace(/^\n/, '')).filter(Boolean)
  const files: GitCommitFile[] = []
  for (let i = 0; i < fields.length; i++) {
    const letter = fields[i]![0]!
    // With a number after it, how much is still the same
    const from = /^[RC]\d/.test(fields[i]!) ? join(top, fields[++i]!) : undefined
    files.push({ path: join(top, fields[++i]!), kind: KINDS[letter] ?? 'modified', ...(letter === 'R' && { from }) })
  }
  return files
}

/** The id goes to git as an argument, where other text could mean something else. */
function checked(id: string): string {
  if (!/^[0-9a-f]{40,64}$/.test(id)) throw new Error(`Not a commit: ${id}`)
  return id
}

const nameIn = (root: string, path: string) => relative(root, path).replaceAll('\\', '/') || '.'

export async function log(root: string, explorer: Explorer, request: { path: string; limit: number }): Promise<{ commits: GitCommit[]; more: boolean }> {
  const path = await explorer.allowed(request.path)
  const limit = Math.min(Math.max(1, Math.floor(request.limit) || 1), MAX_COMMITS)
  // Nothing was committed yet
  if (!await git(root, ['rev-parse', '-q', '--verify', 'HEAD']).catch(() => null)) return { commits: [], more: false }
  // One that is gone is taken for a file
  const isFolder = (await lstat(path).catch(() => null))?.isDirectory() ?? false
  // `-c`: of a merge, only what was changed to make it fit
  const following = isFolder ? [] : ['--follow', '-c', '--name-status']
  const [out, up] = await Promise.all([
    git(root, ['log', '-z', `--max-count=${limit + 1}`, '--format=%x01%H%x02%s%x02%an%x02%ct%x02', ...following, '--', nameIn(root, path)]).then(String),
    git(root, ['rev-parse', '--show-cdup']).then(String),
  ])
  const top = join(root, up.trim())
  const found = out.split('\x01').slice(1).map((told): GitCommit => {
    const [id, title, author, time, files] = told.split('\x02')
    const commit = { id: id!, title: title!, author: author!, time: Number(time) * 1000 }
    return isFolder ? commit : { ...commit, file: filesIn(files!, top)[0] }
  })
  // From before it was moved into the folder, or a merge that left it as it was
  const commits = found.slice(0, limit).filter(({ file }) => isFolder || (file && isWithin(file.path, root)))
  return { commits, more: found.length > limit && limit < MAX_COMMITS }
}

export async function commitFiles(root: string, explorer: Explorer, { id, path }: { id: string; path: string }): Promise<GitCommitFile[]> {
  const folder = nameIn(root, await explorer.allowed(path))
  return filesIn(String(await git(root, ['show', '-m', '--first-parent', '--format=', '--name-status', '-z', '--no-renames', '--relative', checked(id), '--', folder])), root)
}

export async function commitDiff(root: string, explorer: Explorer, { id, path, from = path }: { id: string; path: string; from?: string }): Promise<GitDiff> {
  const [before, after] = await Promise.all([explorer.allowed(from), explorer.allowed(path)])
  const [original, modified] = await Promise.all([
    textAt(root, `${checked(id)}^:./${nameIn(root, before)}`),
    textAt(root, `${id}:./${nameIn(root, after)}`),
  ])
  if (typeof original !== 'string') return original
  return typeof modified === 'string' ? { original, modified } : modified
}

/** A file as a commit left it; as it was before, when that commit deleted it. */
export async function versionOf(root: string, id: string, path: string): Promise<{ bytes: Buffer; executable: boolean }> {
  const name = nameIn(root, path)
  for (const commit of [checked(id), `${id}^`]) {
    const [mode] = String(await git(root, ['ls-tree', '-z', commit, '--', name]).catch(() => '')).split(' ')
    if (!mode) continue
    if (!mode.startsWith('100')) throw new Error('Not a file')
    // As it is on disk: with the line ends, and what is stored elsewhere, that the repository asks for
    return { bytes: await git(root, ['cat-file', '--filters', `${commit}:./${name}`]), executable: mode === '100755' }
  }
  throw new Error('The file is not in that commit')
}
