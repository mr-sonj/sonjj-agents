/** The file on disk against the text typed here, to choose between the two. */

import * as React from 'react'
import { ShikiDiffViewer } from '@craft-agent/ui'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/hooks/useTheme'
import { lineEnd } from './editor-text'
import type { OpenFile } from './open-file'
import { errorText, useSelected } from './use-files'

const plainEnds = (text: string) => lineEnd(text) === '\r\n' ? text.replaceAll('\r\n', '\n') : text

export default function ConflictDiff({ file }: { file: OpenFile }) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const text = useSelected(file, state => state.text)
  // A new one each time the disk is looked at
  const problem = useSelected(file, state => state.problem)
  const [disk, setDisk] = React.useState<{ text: string } | { error: string } | null>(null)

  React.useEffect(() => {
    let stale = false
    file.onDisk().then(
      found => { if (!stale) setDisk({ text: found }) },
      error => { if (!stale) setDisk({ error: errorText(error) }) },
    )
    return () => { stale = true }
  }, [file, problem])

  if (!disk) return null
  if ('error' in disk) return <p className="p-4 text-label-sm text-secondary">{t('sonjjFiles.reloadFailed')}: {disk.error}</p>
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="shrink-0 px-4 py-2 text-label-sm text-tertiary">{t('sonjjFiles.compareHint')}</p>
      <ShikiDiffViewer original={plainEnds(disk.text)} modified={plainEnds(text)} filePath={file.state.path} theme={isDark ? 'dark' : 'light'} className="min-h-0 flex-1" />
    </div>
  )
}
