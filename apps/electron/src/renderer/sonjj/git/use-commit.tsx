/** Committing, with the questions that may come up first. */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { RenameDialog } from '@/components/ui/rename-dialog'
import { ConfirmDialog } from '../files/ConfirmDialog'
import type { FilesStore } from '../files/store'
import { type ChangedFiles, type CommitAnswers, gitStore } from './store'
import { useAttempt } from './use-attempt'

const two = (value: number) => String(value).padStart(2, '0')
export const defaultMessage = (now = new Date()) =>
  `vault backup: ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`

interface Commit {
  message: string
  /** Of one repository each, and not committed yet. 'all': every change in the workspace's folder */
  left: ('all' | ChangedFiles)[]
  /** What was answered so far */
  answers: CommitAnswers
  onDone: () => void
}

/** `dialogs` has to be drawn by who uses it. `root`: the top of the workspace's files */
export function useCommit(files: FilesStore, root: string | undefined) {
  const { t } = useTranslation()
  const git = gitStore(files)
  const attempt = useAttempt()
  const [secrets, setSecrets] = React.useState<{ paths: string[]; commit: Commit } | null>(null)
  const [author, setAuthor] = React.useState<{ text: string; commit: Commit } | null>(null)

  const run = (commit: Commit) => attempt(t('sonjjGit.commitFailed'), async () => {
    const { message, answers, onDone } = commit
    for (let i = 0; i < commit.left.length; i++) {
      const files = commit.left[i]!
      const answer = await git.commit(message, answers, files === 'all' ? undefined : files)
      if (!answer) continue
      const rest = { ...commit, left: commit.left.slice(i) }
      if (answer.needs === 'secrets') setSecrets({ paths: answer.paths, commit: rest })
      else setAuthor({ text: '', commit: rest })
      return
    }
    onDone()
  })

  const dialogs = (
    <>
      <RenameDialog
        open={author !== null}
        onOpenChange={isOpen => !isOpen && setAuthor(null)}
        title={t('sonjjGit.authorTitle')}
        placeholder="Name <name@example.com>"
        value={author?.text ?? ''}
        onValueChange={text => setAuthor(known => known && { ...known, text })}
        onSubmit={() => {
          const { text, commit } = author!
          setAuthor(null)
          void run({ ...commit, answers: { ...commit.answers, author: text } })
        }}
      />
      {secrets && (
        <ConfirmDialog
          title={t('sonjjGit.secretsTitle')}
          description={
            <div className="flex flex-col gap-2 [overflow-wrap:anywhere]">
              <p>{t('sonjjGit.secretsDesc')}</p>
              <ul className="max-h-40 overflow-y-auto text-foreground">
                {secrets.paths.map(path => <li key={path}>{root ? path.slice(root.length + 1) : path}</li>)}
              </ul>
            </div>
          }
          action={t('sonjjGit.commitAnyway')}
          onConfirm={() => void run({ ...secrets.commit, answers: { ...secrets.commit.answers, withSecrets: true } })}
          onClose={() => setSecrets(null)}
        />
      )}
    </>
  )
  const commit = (message: string, left: Commit['left'], onDone: () => void) => run({ message, left, answers: {}, onDone })
  return { commit, dialogs }
}
