/** What can be done with the changes of a file or folder since the last commit: from its menu in a tree, and in a line below the folder of a chat. */

import * as React from 'react'
import { Check, FileDiff, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { StyledContextMenuItem, StyledContextMenuSeparator } from '@/components/ui/styled-context-menu'
import type { FilesStore } from '../files/store'
import { useSelected } from '../files/use-files'
import { DiscardDialog } from './DiscardDialog'
import { useMark } from './marks'
import { type ChangedFiles, gitStore } from './store'
import { useAttempt } from './use-attempt'
import { defaultMessage, useCommit } from './use-commit'
import { useDiffs } from './use-diffs'

export interface ChangesActions {
  show: (path: string) => void
  /** At once, with the date as the message */
  commit: (path: string) => void
  /** Asks first */
  discard: (path: string) => void
}

const pathsOf = (found: ChangedFiles[]) => found.flatMap(({ paths }) => paths)

/** Kept outside the menu, which is gone once something in it is picked. `dialogs` has to be drawn by who uses it. */
export function useChangesActions(files: FilesStore, root: string | undefined) {
  const { t } = useTranslation()
  const git = gitStore(files)
  const attempt = useAttempt()
  const { show, overlay } = useDiffs(files)
  const { commit, dialogs: commitDialogs } = useCommit(files, root)
  const [discarding, setDiscarding] = React.useState<ChangedFiles[] | null>(null)

  const actions: ChangesActions = {
    show: path => void show(git.changesAt(path)),
    commit: path => {
      const found = git.changedFilesAt(path)
      const message = defaultMessage()
      // Changed back since the menu was opened
      if (found.length > 0) void commit(message, found, () => toast.success(t('sonjjGit.committed', { count: pathsOf(found).length }), { description: message }))
    },
    discard: path => {
      const found = git.changedFilesAt(path)
      if (found.length > 0) setDiscarding(found)
    },
  }
  const discard = (found: ChangedFiles[]) => attempt(t('sonjjGit.discardFailed'), async () => {
    for (const { paths, folder } of found) await git.discard(paths, folder)
  })
  const dialogs = (
    <>
      {overlay}
      {commitDialogs}
      {discarding && <DiscardDialog paths={pathsOf(discarding)} onConfirm={() => void discard(discarding)} onClose={() => setDiscarding(null)} />}
    </>
  )
  return { actions, dialogs }
}

/** Nothing where nothing changed */
export function ChangesMenuItems({ files, path, isFolder, actions }: { files: FilesStore; path: string; isFolder: boolean; actions: ChangesActions }) {
  const { t } = useTranslation()
  const git = gitStore(files)
  const busy = useSelected(git, state => state.busy)
  const isUnfinished = useSelected(git, () => git.isUnfinishedAt(path))
  if (!useMark(files, path)) return null
  return (
    <>
      <StyledContextMenuItem onSelect={() => actions.show(path)}><FileDiff className="h-3.5 w-3.5" />{t('sonjjGit.showChanges')}</StyledContextMenuItem>
      {/* A merge is committed whole, in the panel */}
      {isFolder && !isUnfinished && <StyledContextMenuItem disabled={busy} onSelect={() => actions.commit(path)}><Check className="h-3.5 w-3.5" />{t('sonjjGit.commit')}</StyledContextMenuItem>}
      {/* Of a whole folder that would throw away what the merge brought in, and still count as merged */}
      {!(isUnfinished && isFolder) && <StyledContextMenuItem disabled={busy} onSelect={() => actions.discard(path)}><Undo2 className="h-3.5 w-3.5" />{t('sonjjGit.discard')}</StyledContextMenuItem>}
      <StyledContextMenuSeparator />
    </>
  )
}

/** A line for a whole folder; nothing where nothing changed */
export function ChangesBar({ files, path, actions }: { files: FilesStore; path: string; actions: ChangesActions }) {
  const { t } = useTranslation()
  const git = gitStore(files)
  const busy = useSelected(git, state => state.busy)
  const count = useSelected(git, () => git.changesAt(path).length)
  const isUnfinished = useSelected(git, () => git.isUnfinishedAt(path))
  if (count === 0) return null
  return (
    <div className="flex shrink-0 items-center gap-1 border-t border-subtle py-1 pl-4 pr-2 text-label-sm text-secondary">
      <span className="min-w-0 flex-1 truncate">{t('sonjjGit.changes', { count })}</span>
      <HeaderIconButton icon={<FileDiff className="size-3.5" />} tooltip={t('sonjjGit.showAll')} onClick={() => actions.show(path)} />
      {/* As in the menu */}
      {!isUnfinished && (
        <>
          <HeaderIconButton icon={<Undo2 className="size-3.5" />} tooltip={t('sonjjGit.discardAll')} disabled={busy} onClick={() => actions.discard(path)} />
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => actions.commit(path)}><Check className="size-3.5" />{t('sonjjGit.commit')}</Button>
        </>
      )}
    </div>
  )
}
