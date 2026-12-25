import * as React from 'react'
import { ServerDirectoryBrowser } from '@/components/ServerDirectoryBrowser'
import { useDirectoryPicker } from '@/hooks/useDirectoryPicker'

interface FolderPickerProps {
  onSelect: (path: string) => void
  /** Where the server's folder browser opens */
  initialPath?: string
  children: (pick: () => void) => React.ReactNode
}

/** Picks a folder of the computer the workspace runs on: a native dialog here, a browser of the server's folders for a remote one. */
export function FolderPicker({ onSelect, initialPath, children }: FolderPickerProps) {
  const { pickDirectory, showServerBrowser, serverBrowserMode, cancelServerBrowser, confirmServerBrowser } = useDirectoryPicker(onSelect)
  return (
    <>
      {children(pickDirectory)}
      <ServerDirectoryBrowser
        open={showServerBrowser}
        mode={serverBrowserMode}
        onSelect={confirmServerBrowser}
        onCancel={cancelServerBrowser}
        initialPath={initialPath || undefined}
      />
    </>
  )
}
