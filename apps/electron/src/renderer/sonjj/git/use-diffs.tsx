/** Showing what changed in files since the last commit, from the trees and from the panel below one. */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { GitChange } from '@craft-agent/shared/sonjj/files/types'
import type { FilesStore } from '../files/store'
import { useOpenFile } from '../files/use-files'
import { diffSettings, GitDiff, type ShownDiff } from './GitDiff'
import { readDiffs } from './read-diffs'
import { useAttempt } from './use-attempt'

/** `overlay` has to be drawn by who uses it. `reading`: while the files are looked at */
export function useDiffs(files: FilesStore) {
  const { t } = useTranslation()
  const openFile = useOpenFile(files)
  const attempt = useAttempt()
  const [diff, setDiff] = React.useState<ShownDiff | null>(null)
  const [reading, setReading] = React.useState(false)

  const showOne = async ({ path, kind }: GitChange) => {
    const [found, settings] = await Promise.all([files.api('gitDiff', { path }), diffSettings()])
    if (!('unreadable' in found)) setDiff({ files: [{ path, ...found }], settings })
    // A picture and the like: shown as it is now
    else if (kind !== 'deleted' && found.unreadable !== 'folder') await openFile(path)
    else toast.info(t('sonjjGit.noDiff'))
  }
  const showAll = async (changes: GitChange[]) => {
    const [found, settings] = await Promise.all([readDiffs(files.api, changes), diffSettings()])
    if (found.length < changes.length) toast.info(t('sonjjGit.showAll'), { description: t('sonjjGit.someShown', { shown: found.length, count: changes.length }) })
    if (found.length > 0) setDiff({ files: found, settings })
  }
  const show = async (changes: GitChange[]) => {
    if (changes.length === 0) return
    setReading(true)
    await attempt(t('sonjjFiles.openFailed'), () => changes.length === 1 ? showOne(changes[0]!) : showAll(changes))
    setReading(false)
  }

  return { show, setDiff, reading, overlay: diff && <GitDiff diff={diff} onClose={() => setDiff(null)} /> }
}
