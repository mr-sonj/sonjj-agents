/** Below the tree: what changed since the last commit, and undoing, committing and pushing it. */

import * as React from 'react'
import { ArrowDown, ArrowUp, Check, EyeOff, FileDiff, GitBranch, History, LoaderCircle, Sparkles, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { GitChange, GitSignIn } from '@craft-agent/shared/sonjj/files/types'
import { Button } from '@/components/ui/button'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { RenameDialog } from '@/components/ui/rename-dialog'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from '../files/ConfirmDialog'
import { folderOf, nameOf } from '../files/paths'
import type { FilesStore } from '../files/store'
import { errorText, useOpenFile, useSelected } from '../files/use-files'
import { diffSettings, GitDiff, type ShownDiff } from './GitDiff'
import { GitHistory } from './GitHistory'
import { MARKS, MAX_ROWS } from './marks'
import { readDiffs } from './read-diffs'
import { RowButton } from './RowButton'
import { type CommitAnswers, gitStore, UnsavedError } from './store'

const two = (value: number) => String(value).padStart(2, '0')
const defaultMessage = (now = new Date()) =>
  `vault backup: ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`

export function GitPanel({ files, root }: { files: FilesStore; root: string }) {
  const { t } = useTranslation()
  // `useChangedCount`, in the tab over the tree, keeps it up to date
  const git = gitStore(files)
  const status = useSelected(git, state => state.status)
  const busy = useSelected(git, state => state.busy)
  const error = useSelected(git, state => state.error)
  const history = useSelected(git, state => state.history)
  const [message, setMessage] = React.useState(git.message)
  const [discarding, setDiscarding] = React.useState<GitChange[] | null>(null)
  const [remote, setRemote] = React.useState<string | null>(null)
  const [writing, setWriting] = React.useState(false)
  const [refused, setRefused] = React.useState<GitSignIn & { title: string } | null>(null)
  const [diff, setDiff] = React.useState<ShownDiff | null>(null)
  const [reading, setReading] = React.useState(false)
  const [aborting, setAborting] = React.useState(false)
  /** A commit that needs an answer first, and what was answered so far */
  const [secrets, setSecrets] = React.useState<{ paths: string[]; answers: CommitAnswers } | null>(null)
  const [author, setAuthor] = React.useState<{ text: string; answers: CommitAnswers } | null>(null)
  const openFile = useOpenFile(files)

  const type = (text: string) => {
    git.message = text
    setMessage(text)
  }
  const attempt = async (title: string, action: () => Promise<unknown>) => {
    try {
      await action()
    } catch (err) {
      toast.error(title, { description: err instanceof UnsavedError ? t('sonjjFiles.unsavedTitle', { name: nameOf(err.path) }) : errorText(err) })
    }
  }

  // Of a repository below a folder that is in none
  if (history !== null && (!status || status === 'no-repository')) {
    return (
      <div className="flex max-h-[50%] shrink-0 flex-col gap-1.5 border-t border-subtle px-2 py-2">
        <GitHistory key={history} files={files} git={git} root={root} path={history} attempt={attempt} onDiff={setDiff} />
        {diff && <GitDiff diff={diff} onClose={() => setDiff(null)} />}
      </div>
    )
  }
  if (!status || status === 'no-repository') {
    if (!status && !error) return null
    return (
      <div className="flex shrink-0 items-center gap-1.5 border-t border-subtle py-2 pl-3.5 pr-2 text-label-sm text-secondary">
        <GitBranch className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{error ?? t('sonjjGit.noRepository')}</span>
        {status && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void attempt(t('sonjjGit.initFailed'), git.init)}>{t('sonjjGit.init')}</Button>}
      </div>
    )
  }
  const { branch, ahead, behind, merging, rebasing, changes } = status
  const hasChanges = changes.length > 0 || merging
  const canCommit = hasChanges && !rebasing

  const online = (title: string, action: () => Promise<GitSignIn | null>) => attempt(title, async () => {
    const answer = await action()
    setRefused(answer && { ...answer, title })
  })
  const pull = () => online(t('sonjjGit.pullFailed'), git.pull)
  const fetch = () => online(t('sonjjGit.fetchFailed'), git.fetch)
  const push = (to?: string) => online(t('sonjjGit.pushFailed'), async () => {
    const answer = await git.push(to)
    if (answer !== 'behind') return answer
    toast.info(t('sonjjGit.pushFailed'), { description: t('sonjjGit.pushBehind'), action: { label: t('sonjjGit.pull'), onClick: () => void pull() } })
    return null
  })
  const commit = (answers: CommitAnswers = {}) => attempt(t('sonjjGit.commitFailed'), async () => {
    const answer = await git.commit(message.trim() || defaultMessage(), answers)
    if (answer?.needs === 'secrets') setSecrets({ paths: answer.paths, answers })
    else if (answer?.needs === 'author') setAuthor({ text: '', answers })
    else type('')
  })
  const write = async () => {
    setWriting(true)
    await attempt(t('sonjjGit.writeFailed'), async () => {
      const written = await git.writeMessage()
      if (written) type(written)
    })
    setWriting(false)
  }
  const show = ({ path, kind }: GitChange) => attempt(t('sonjjFiles.openFailed'), async () => {
    const [found, settings] = await Promise.all([files.api('gitDiff', { path }), diffSettings()])
    if (!('unreadable' in found)) setDiff({ files: [{ path, ...found }], settings })
    // A picture and the like: shown as it is now
    else if (kind !== 'deleted' && found.unreadable !== 'folder') await openFile(path)
    else toast.info(t('sonjjGit.noDiff'))
  })

  const showAll = async () => {
    setReading(true)
    await attempt(t('sonjjFiles.openFailed'), async () => {
      const [found, settings] = await Promise.all([readDiffs(files.api, changes), diffSettings()])
      if (found.length < changes.length) toast.info(t('sonjjGit.showAll'), { description: t('sonjjGit.someShown', { shown: found.length, count: changes.length }) })
      if (found.length > 0) setDiff({ files: found, settings })
    })
    setReading(false)
  }

  return (
    <div className="flex max-h-[50%] shrink-0 flex-col gap-1.5 border-t border-subtle px-2 py-2">
      <div className="flex shrink-0 items-center gap-1 pl-1.5 text-label-sm text-secondary">
        <button
          type="button"
          title={[branch, ahead !== null && t('sonjjGit.fetch')].filter(Boolean).join('\n')}
          disabled={busy || ahead === null}
          onClick={() => void fetch()}
          className="flex min-w-0 flex-1 items-center gap-1 rounded-sm text-left outline-none enabled:hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
        >
          {busy ? <LoaderCircle className="size-3.5 shrink-0 animate-spin" /> : <GitBranch className="size-3.5 shrink-0" />}
          <span className="truncate">{branch ?? t('sonjjGit.noBranch')}</span>
        </button>
        {ahead !== null && (
          <Button size="sm" variant="ghost" className="gap-0.5 px-1.5" title={t('sonjjGit.pull')} aria-label={t('sonjjGit.pull')} disabled={busy || merging} onClick={() => void pull()}>
            <ArrowDown className="size-3.5" />{behind > 0 && behind}
          </Button>
        )}
        <HeaderIconButton
          icon={<History className="size-3.5" />}
          tooltip={t('sonjjGit.history')}
          aria-pressed={history !== null}
          onClick={() => git.showHistory(history === null ? root : null)}
          className="aria-pressed:bg-fill-hover aria-pressed:text-foreground"
        />
        {/* Not while what it would commit is out of sight */}
        <Button size="sm" variant="ghost" disabled={busy || !canCommit || history !== null} onClick={() => void commit()}>
          <Check className="size-3.5" />{t('sonjjGit.commit')}
        </Button>
        <Button size="sm" variant="ghost" className="gap-0.5 px-1.5" title={t('sonjjGit.push')} aria-label={t('sonjjGit.push')} disabled={busy || !status.push} onClick={() => status.push === 'needs-remote' ? setRemote(git.remote) : void push()}>
          <ArrowUp className="size-3.5" />{!!ahead && ahead}
        </Button>
      </div>
      {error && <p className="shrink-0 px-1.5 text-label-sm text-(--destructive-text) [overflow-wrap:anywhere]">{error}</p>}
      {merging && (
        <div className="flex shrink-0 items-center gap-1 pl-1.5 text-label-sm text-secondary">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t('sonjjGit.merging')}</span>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAborting(true)}>{t('sonjjGit.abortMerge')}</Button>
        </div>
      )}
      {rebasing && <p className="shrink-0 px-1.5 text-label-sm text-secondary [overflow-wrap:anywhere]">{t('sonjjGit.rebasing')}</p>}
      {history !== null && <GitHistory key={history} files={files} git={git} root={root} path={history} attempt={attempt} onDiff={setDiff} />}
      {history === null && hasChanges && (
        <>
          {canCommit && <div className="relative shrink-0">
            <Textarea
              value={message}
              rows={1}
              onChange={event => type(event.target.value)}
              onKeyDown={event => event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !busy && void commit()}
              placeholder={defaultMessage()}
              aria-label={t('sonjjGit.message')}
              // What is written meanwhile would be replaced
              readOnly={writing}
              className="max-h-32 min-h-0 resize-none pr-9"
            />
            <HeaderIconButton
              icon={writing ? <LoaderCircle className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              tooltip={t('sonjjGit.write')}
              disabled={busy || changes.length === 0}
              onClick={() => void write()}
              className="absolute right-1 top-1"
            />
          </div>}
          <div className="flex shrink-0 items-center pl-1.5 text-label-sm text-tertiary">
            <span className="flex-1">{t('sonjjGit.changes', { count: changes.length })}</span>
            <HeaderIconButton
              icon={reading ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileDiff className="size-3.5" />}
              tooltip={t('sonjjGit.showAll')}
              disabled={reading || changes.length === 0}
              onClick={() => void showAll()}
            />
            {/* In a merge that would throw away what came in, and still count as merged */}
            {canCommit && !merging && <HeaderIconButton icon={<Undo2 className="size-3.5" />} tooltip={t('sonjjGit.discardAll')} disabled={busy} onClick={() => setDiscarding(changes)} />}
          </div>
          <div className="min-h-0 overflow-y-auto">
            {changes.slice(0, MAX_ROWS).map(change => {
              const { letter, color } = MARKS[change.kind]
              return (
                <div key={change.path} className="group flex h-7 items-center rounded-md pr-1 hover:bg-fill-hover">
                  <button type="button" title={change.path} onClick={() => void show(change)} className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-1.5 text-left text-label outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring">
                    <span className={cn('max-w-[70%] shrink-0 truncate', color, change.kind === 'deleted' && 'line-through')}>{nameOf(change.path)}</span>
                    <span className="min-w-0 flex-1 truncate text-label-sm text-tertiary">{folderOf(change.path).slice(root.length + 1)}</span>
                  </button>
                  {change.kind === 'conflict' && (
                    <RowButton icon={<Check className="size-3.5" />} label={t('sonjjGit.resolve')} disabled={busy} onClick={() => void attempt(t('sonjjGit.resolveFailed'), () => git.resolve(change.path))} />
                  )}
                  {change.kind === 'new' && (
                    <RowButton icon={<EyeOff className="size-3.5" />} label={t('sonjjGit.ignore')} disabled={busy} onClick={() => void attempt(t('sonjjGit.ignoreFailed'), () => git.ignore(change.path))} />
                  )}
                  <RowButton icon={<Undo2 className="size-3.5" />} label={t('sonjjGit.discard')} disabled={busy} onClick={() => setDiscarding([change])} />
                  <span className={cn('w-4 shrink-0 text-center text-label-sm font-medium', color)}>{letter}</span>
                </div>
              )
            })}
            {changes.length > MAX_ROWS && <p className="px-1.5 py-1 text-label-sm text-tertiary">+{changes.length - MAX_ROWS}</p>}
          </div>
        </>
      )}

      <RenameDialog
        open={remote !== null}
        onOpenChange={isOpen => !isOpen && setRemote(null)}
        title={t('sonjjGit.remoteTitle')}
        placeholder="https://github.com/name/repository.git"
        value={remote ?? ''}
        onValueChange={setRemote}
        onSubmit={() => {
          git.remote = remote!.trim()
          setRemote(null)
          void push(git.remote)
        }}
      />
      {refused && (
        <ConfirmDialog
          title={refused.title}
          description={
            <div className="flex flex-col gap-2 [overflow-wrap:anywhere]">
              <p>{t('sonjjGit.signIn', { computer: refused.computer })}</p>
              <code className="select-text rounded-md bg-fill-hover px-2 py-1.5 text-foreground">{refused.command}</code>
              <p className="text-label-sm">{refused.said}</p>
            </div>
          }
          action={t('common.copy')}
          danger={false}
          onConfirm={() => void navigator.clipboard.writeText(refused.command)}
          onClose={() => setRefused(null)}
        />
      )}
      <RenameDialog
        open={author !== null}
        onOpenChange={isOpen => !isOpen && setAuthor(null)}
        title={t('sonjjGit.authorTitle')}
        placeholder="Name <name@example.com>"
        value={author?.text ?? ''}
        onValueChange={text => setAuthor(known => known && { ...known, text })}
        onSubmit={() => {
          setAuthor(null)
          void commit({ ...author!.answers, author: author!.text })
        }}
      />
      {secrets && (
        <ConfirmDialog
          title={t('sonjjGit.secretsTitle')}
          description={
            <div className="flex flex-col gap-2 [overflow-wrap:anywhere]">
              <p>{t('sonjjGit.secretsDesc')}</p>
              <ul className="max-h-40 overflow-y-auto text-foreground">
                {secrets.paths.map(path => <li key={path}>{path.slice(root.length + 1)}</li>)}
              </ul>
            </div>
          }
          action={t('sonjjGit.commitAnyway')}
          onConfirm={() => void commit({ ...secrets.answers, withSecrets: true })}
          onClose={() => setSecrets(null)}
        />
      )}
      {aborting && (
        <ConfirmDialog
          title={t('sonjjGit.abortMergeTitle')}
          description={t('sonjjGit.abortMergeDesc')}
          action={t('sonjjGit.abortMerge')}
          onConfirm={() => void attempt(t('sonjjGit.abortMergeFailed'), git.abortMerge)}
          onClose={() => setAborting(false)}
        />
      )}
      {diff && <GitDiff diff={diff} onClose={() => setDiff(null)} />}
      {discarding && (
        <ConfirmDialog
          title={discarding.length === 1 ? t('sonjjGit.discardTitle', { name: nameOf(discarding[0]!.path) }) : t('sonjjGit.discardAllTitle', { count: discarding.length })}
          description={t('sonjjGit.discardDesc')}
          action={t('sonjjGit.discard')}
          onConfirm={() => void attempt(t('sonjjGit.discardFailed'), () => git.discard(discarding.map(change => change.path)))}
          onClose={() => setDiscarding(null)}
        />
      )}
    </div>
  )
}
