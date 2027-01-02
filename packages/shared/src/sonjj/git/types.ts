/** Git for the workspace's folder. Asked for along with the file operations. Paths are absolute. */

export interface GitChange {
  path: string
  /** Since the last commit, staged or not. A renamed file is one deleted and one new. */
  kind: 'modified' | 'new' | 'deleted' | 'conflict'
}

export interface GitStatus {
  /** Null when no branch is checked out */
  branch: string | null
  /** Commits not pushed yet; null when the branch is nowhere to push to yet */
  ahead: number | null
  /** Commits the last fetch found on the remote */
  behind: number
  /** Null when there is nothing to push; `needs-remote` when nobody said where to yet */
  push: 'ready' | 'needs-remote' | null
  /** A merge was started and is not committed yet */
  merging: boolean
  /** A rebase stopped halfway: it has to be finished where it was started, a commit here would end up in the middle of it */
  rebasing: boolean
  changes: GitChange[]
}

export type GitDiff = { original: string; modified: string } | { unreadable: 'binary' | 'too-large' | 'folder' }

/** A file as one commit left it. */
export interface GitCommitFile extends GitChange {
  /** What it was called before, when this commit moved it */
  from?: string
}

export interface GitCommit {
  id: string
  title: string
  author: string
  /** Milliseconds */
  time: number
  /** In the history of one file: that file, by the name it had then */
  file?: GitCommitFile
}

/** Git was not let in to the remote. `computer` is where it runs. */
export interface GitSignIn {
  computer: string
  /** To run in a terminal there */
  command: string
  said: string
}

/** What a commit has to know first. Nothing was committed. */
export type GitCommitNeeds =
  /** New files that may hold secrets: agree to them, or ignore them */
  | { needs: 'secrets'; paths: string[] }
  /** Git does not know who commits */
  | { needs: 'author' }

/** Not done yet: ask again with `gitWait`. The app's `filesApi` does, nobody else sees it. */
export interface GitPending {
  pending: string
}

export interface GitOperations {
  /**
   * `no-repository`: one can be made here. Null when git is of no use here: not installed, or this is the home folder.
   * `folder`: one below, asked about only when it is in a repository of its own, else null.
   */
  gitStatus: { request: { folder?: string }; result: GitStatus | 'no-repository' | null }
  gitInit: { request: object; result: null }
  /** The last commit against the disk */
  gitDiff: { request: { path: string }; result: GitDiff }
  /** Back to the last commit; new files go to the trash. `folder`: when they are in a repository of its own, a folder in there */
  gitDiscard: { request: { paths: string[]; folder?: string }; result: null }
  /** A message for the changes, written by the workspace's small model */
  gitMessage: { request: object; result: string }
  /** Commit every change in the folder. The list of files is added to the message. `author`: `Name <email>`, kept for the repository. */
  gitCommit: { request: { message: string; withSecrets?: boolean; author?: string }; result: GitCommitNeeds | null }
  /** The same for these files only, and not during a merge. An operation of its own: a server without it must not commit everything. `folder`: as in `gitDiscard` */
  gitCommitSome: { request: { message: string; paths: string[]; folder?: string; withSecrets?: boolean; author?: string }; result: GitCommitNeeds | null }
  /** A file with a conflict is as it should be now */
  gitResolve: { request: { path: string }; result: null }
  /** Leave a new file out of Git from now on */
  gitIgnore: { request: { path: string }; result: null }
  /** Only look for new commits on the remote */
  gitFetch: { request: object; result: GitSignIn | null }
  /** Get the new commits and merge them. With conflicts the merge is left open: `merging` */
  gitPull: { request: object; result: GitSignIn | null }
  /** Give up the merge: back to before it */
  gitAbortMerge: { request: object; result: null }
  /** `remote`: where to, the first time. Kept only once the push worked. `behind`: there are commits to pull first. */
  gitPush: { request: { remote?: string }; result: GitSignIn | 'behind' | null }
  /** The commits that changed a file or folder, newest first. A file is followed when it was moved. */
  gitLog: { request: { path: string; limit: number }; result: { commits: GitCommit[]; more: boolean } }
  /** What a commit changed in a folder */
  gitCommitFiles: { request: { id: string; path: string }; result: GitCommitFile[] }
  /** A commit against the one before it */
  gitCommitDiff: { request: { id: string; path: string; from?: string }; result: GitDiff }
  /** Put a file back in `to` as a commit left it, or as it was before a commit that deleted it. What is in `to` and in no commit goes to the trash. */
  gitRestore: { request: { id: string; path: string; to: string }; result: null }
  /** The answer of the request that was `pending` */
  gitWait: { request: { id: string }; result: unknown }
}

export type GitRequest = { [Op in keyof GitOperations]: { op: Op } & GitOperations[Op]['request'] }[keyof GitOperations]
export type GitResult = GitOperations[keyof GitOperations]['result']
