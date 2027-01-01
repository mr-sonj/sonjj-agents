/** Earlier commits of the folder, or of one file or folder in it: what they changed, and putting a file back as it was. */

import * as React from 'react'
import { ArrowLeft, ChevronRight, History, LoaderCircle, RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { GitCommit, GitCommitFile } from '@craft-agent/shared/sonjj/files/types'
import { Button } from '@/components/ui/button'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { StyledContextMenuItem } from '@/components/ui/styled-context-menu'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from '../files/ConfirmDialog'
import { folderOf, isIn, nameOf } from '../files/paths'
import { showShownTree, type FilesStore } from '../files/store'
import { errorText, useSelected } from '../files/use-files'
import { diffSettings, type ShownDiff } from './GitDiff'
import { MARKS, MAX_ROWS } from './marks'
import { RowButton } from './RowButton'
import { gitStore, type GitStore } from './store'

const PAGE = 50

interface Restoring { commit: GitCommit; file: GitCommitFile; to: string }

export function GitHistory({ files, git, root, path, attempt, onDiff }: {
  files: FilesStore
  git: GitStore
  root: string
  path: string
  attempt: (title: string, action: () => Promise<unknown>) => Promise<void>
  onDiff: (diff: ShownDiff) => void
}) {
  const { t, i18n } = useTranslation()
  const marks = useSelected(git, state => state.marks)
  const busy = useSelected(git, state => state.busy)
  const [limit, setLimit] = React.useState(PAGE)
  const [found, setFound] = React.useState<{ commits: GitCommit[]; more: boolean } | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [open, setOpen] = React.useState<string | null>(null)
  const [restoring, setRestoring] = React.useState<Restoring | null>(null)

  // The marks are new ones each time the disk was looked at
  React.useEffect(() => {
    let stale = false
    files.api('gitLog', { path, limit }).then(
      answer => { if (!stale) { setFound(answer); setError(null) } },
      err => { if (!stale) setError(errorText(err)) },
    )
    return () => { stale = true }
  }, [files, path, limit, marks])

  const timeOf = React.useMemo(() => {
    const format = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'short', timeStyle: 'short' })
    return (commit: GitCommit) => format.format(commit.time)
  }, [i18n.language])
  const show = (commit: GitCommit, file: GitCommitFile) => attempt(t('sonjjFiles.openFailed'), async () => {
    const [diff, settings] = await Promise.all([files.api('gitCommitDiff', { id: commit.id, path: file.path, from: file.from }), diffSettings()])
    if ('unreadable' in diff) toast.info(t('sonjjGit.noDiff'))
    else onDiff({ files: [{ path: file.path, ...diff }], settings })
  })

  return (
    <>
      <div className="flex shrink-0 items-center gap-1 text-label-sm text-tertiary">
        <HeaderIconButton icon={<ArrowLeft className="size-3.5" />} tooltip={t('common.back')} onClick={() => git.showHistory(null)} />
        <span className="min-w-0 flex-1 truncate" title={path}>{t('sonjjGit.history')}{path !== root && `: ${nameOf(path)}`}</span>
      </div>
      <div className="min-h-0 overflow-y-auto">
        {error && <p className="px-1.5 text-label-sm text-(--destructive-text) [overflow-wrap:anywhere]">{error}</p>}
        {!found && !error && <LoaderCircle className="m-1.5 size-3.5 animate-spin text-tertiary" />}
        {found?.commits.length === 0 && <p className="px-1.5 py-1 text-label-sm text-tertiary">{t('sonjjGit.noHistory')}</p>}
        {found?.commits.map(commit => {
          const { id, title, author, file } = commit
          const isOpen = open === id
          return (
            <div key={id}>
              <div className="group flex h-7 items-center rounded-md pr-1 hover:bg-fill-hover">
                <button
                  type="button"
                  title={`${title}\n${author}, ${timeOf(commit)}\n${id.slice(0, 8)}`}
                  aria-expanded={file ? undefined : isOpen}
                  onClick={() => file ? void show(commit, file) : setOpen(isOpen ? null : id)}
                  className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-1.5 text-left text-label text-secondary outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {!file && <ChevronRight className={cn('size-3.5 shrink-0 text-tertiary transition-transform duration-micro', isOpen && 'rotate-90')} />}
                  <span className="min-w-0 flex-1 truncate">{title}</span>
                  <span className="shrink-0 text-label-sm text-tertiary">{timeOf(commit)}</span>
                </button>
                {file && <RestoreButton disabled={busy} onClick={() => setRestoring({ commit, file, to: path })} />}
              </div>
              {isOpen && !file && (
                <CommitFiles files={files} id={id} folder={path} root={root} busy={busy} onShow={file => void show(commit, file)} onRestore={file => setRestoring({ commit, file, to: file.path })} />
              )}
            </div>
          )
        })}
        {found?.more && <Button size="sm" variant="ghost" onClick={() => setLimit(limit + PAGE)}>{t('sonjjGit.showOlder')}</Button>}
      </div>
      {restoring && (
        <ConfirmDialog
          title={t('sonjjGit.restoreTitle', { name: nameOf(restoring.to) })}
          description={t(restoring.file.kind === 'deleted' ? 'sonjjGit.restoreDeletedDesc' : 'sonjjGit.restoreDesc', { time: timeOf(restoring.commit) })}
          action={t('sonjjGit.restore')}
          danger={false}
          onConfirm={() => void attempt(t('sonjjGit.restoreFailed'), () => git.restore(restoring.commit.id, restoring.file.path, restoring.to))}
          onClose={() => setRestoring(null)}
        />
      )}
    </>
  )
}

function CommitFiles({ files, id, folder, root, busy, onShow, onRestore }: {
  files: FilesStore
  id: string
  folder: string
  root: string
  busy: boolean
  onShow: (file: GitCommitFile) => void
  onRestore: (file: GitCommitFile) => void
}) {
  const [found, setFound] = React.useState<GitCommitFile[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  React.useEffect(() => {
    let stale = false
    files.api('gitCommitFiles', { id, path: folder }).then(
      answer => { if (!stale) setFound(answer) },
      err => { if (!stale) setError(errorText(err)) },
    )
    return () => { stale = true }
  }, [files, id, folder])

  if (error) return <p className="px-6 text-label-sm text-(--destructive-text) [overflow-wrap:anywhere]">{error}</p>
  return (
    <div className="ml-[13px] border-l border-subtle pl-1">
      {found?.slice(0, MAX_ROWS).map(file => {
        const { letter, color } = MARKS[file.kind]
        return (
          <div key={file.path} className="group flex h-7 items-center rounded-md pr-1 hover:bg-fill-hover">
            <button type="button" title={file.path} onClick={() => onShow(file)} className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-1.5 text-left text-label outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring">
              <span className={cn('max-w-[70%] shrink-0 truncate', color, file.kind === 'deleted' && 'line-through')}>{nameOf(file.path)}</span>
              <span className="min-w-0 flex-1 truncate text-label-sm text-tertiary">{folderOf(file.path).slice(root.length + 1)}</span>
            </button>
            <RestoreButton disabled={busy} onClick={() => onRestore(file)} />
            <span className={cn('w-4 shrink-0 text-center text-label-sm font-medium', color)}>{letter}</span>
          </div>
        )
      })}
      {found && found.length > MAX_ROWS && <p className="px-1.5 py-1 text-label-sm text-tertiary">+{found.length - MAX_ROWS}</p>}
    </div>
  )
}

function RestoreButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  const { t } = useTranslation()
  return <RowButton icon={<RotateCcw className="size-3.5" />} label={t('sonjjGit.restore')} disabled={disabled} onClick={onClick} />
}

/** In the menu of a file or folder in a tree; nothing when it is not in a repository. The history is in the Files tab. */
export function HistoryMenuItem({ files, path }: { files: FilesStore; path: string }) {
  const { t } = useTranslation()
  const git = gitStore(files)
  const inRepository = useSelected(git, ({ status, inside }) => (!!status && status !== 'no-repository') || (inside !== null && isIn(path, inside.folder)))
  if (!inRepository) return null
  return (
    <StyledContextMenuItem onSelect={() => { git.showHistory(path); files.setQuery(''); showShownTree() }}>
      <History className="h-3.5 w-3.5" />{t('sonjjGit.history')}
    </StyledContextMenuItem>
  )
}
