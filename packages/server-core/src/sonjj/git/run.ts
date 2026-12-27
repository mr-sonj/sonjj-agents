/** Running git, and reading what it keeps. */

import { execFile } from 'node:child_process'
import type { GitDiff } from '@craft-agent/shared/sonjj/files/types'
import { MAX_BYTES, textOf } from '../files/operations'

const TIMEOUT_MS = 60_000
export const NOT_INSTALLED = 'Git is not installed'

/** What git prints, exactly: `runGitResult` trims it, which would change the text of a file. */
export function git(root: string, args: string[], input = '', timeout = TIMEOUT_MS): Promise<Buffer> {
  return new Promise((done, fail) => {
    const child = execFile('git', ['-C', root, '--literal-pathspecs', ...args], {
      encoding: 'buffer', timeout, maxBuffer: 32 * 1024 * 1024, windowsHide: true,
      // Nobody is there to type a password. In English, for what it says to be recognized.
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LANGUAGE: 'en' },
    }, (error, stdout, stderr) => {
      if (!error) return done(stdout)
      if (error.code === 'ENOENT') return fail(new Error(NOT_INSTALLED))
      const said = (String(stderr).trim() || String(stdout)).split('\n').filter(line => !/^(hint:|To )/.test(line)).join('\n').trim()
      fail(new Error(said || error.message))
    })
    // Git may be done before it has read everything
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
}

/** The text of a file in a commit, `<commit>:./<path>`; empty when it is not in there. */
export async function textAt(root: string, version: string): Promise<string | Extract<GitDiff, { unreadable: string }>> {
  const size = await git(root, ['cat-file', '-s', version]).then(Number, () => null)
  if (size === null) return ''
  if (size > MAX_BYTES) return { unreadable: 'too-large' }
  return textOf(await git(root, ['cat-file', 'blob', version])) ?? { unreadable: 'binary' }
}
