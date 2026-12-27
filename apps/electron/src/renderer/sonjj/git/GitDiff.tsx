/** What changed in files since the last commit, as the app shows an agent's edits. */

import * as React from 'react'
import { type DiffViewerSettings, MultiDiffPreviewOverlay } from '@craft-agent/ui'
import { useTheme } from '@/hooks/useTheme'
import type { FileDiff } from './read-diffs'

export interface ShownDiff {
  files: FileDiff[]
  /** How the user likes diffs, from the ones in the chat */
  settings?: DiffViewerSettings
}

async function readPreferences(): Promise<Record<string, unknown>> {
  return JSON.parse((await window.electronAPI.readPreferences()).content)
}

export const diffSettings = () => readPreferences().then(found => found.diffViewer as DiffViewerSettings | undefined, () => undefined)

async function saveDiffSettings(settings: DiffViewerSettings): Promise<void> {
  // What cannot be read is not written over
  const preferences = await readPreferences().catch(() => null)
  if (preferences) await window.electronAPI.writePreferences(JSON.stringify({ ...preferences, diffViewer: settings, updatedAt: Date.now() }, null, 2))
}

export function GitDiff({ diff, onClose }: { diff: ShownDiff; onClose: () => void }) {
  const { isDark } = useTheme()
  const { files, settings } = diff
  const changes = React.useMemo(() => files.map(({ path, original, modified }) => ({ id: path, filePath: path, toolType: 'Edit' as const, original, modified })), [files])
  return (
    <MultiDiffPreviewOverlay
      isOpen
      onClose={onClose}
      changes={changes}
      theme={isDark ? 'dark' : 'light'}
      diffViewerSettings={settings}
      onDiffViewerSettingsChange={settings => void saveDiffSettings(settings).catch(() => {})}
    />
  )
}
