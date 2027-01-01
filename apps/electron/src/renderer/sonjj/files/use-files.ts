import * as React from 'react'
import { useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { classifyFile } from '@craft-agent/ui'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { useAppShellContext } from '@/context/AppShellContext'
import { mayChangeFiles, paced } from './agent-changes'
import { hasFileExplorer } from './api'
import type { Place } from './open-file'
import { filesStore, saveAllFiles, type FilesStore } from './store'

/** The files of the workspace on screen; null when its server has no file explorer. */
export function useFilesStore(): FilesStore | null {
  const { activeWorkspaceId } = useAppShellContext()
  return activeWorkspaceId && hasFileExplorer() ? filesStore(activeWorkspaceId) : null
}

/** One value of a store or an open file, so that only its own changes draw again. It has to be a primitive, or kept in the state. */
export const useSelected = <State, T>(from: { subscribe: (listener: () => void) => () => void; getState: () => State }, select: (state: State) => T): T =>
  React.useSyncExternalStore(from.subscribe, () => select(from.getState()))

export const useFilesState = (store: FilesStore) => React.useSyncExternalStore(store.subscribe, store.getState)

export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)

/** Open in a tab what can be edited; pictures, PDFs and the rest as everywhere else in the app. */
export function useOpenFile(store: FilesStore) {
  const { onOpenFile } = useAppShellContext()
  const { t } = useTranslation()
  return React.useCallback(async (path: string, place?: Place) => {
    const { type } = classifyFile(path)
    try {
      if (type === 'image' || type === 'pdf' || !await store.open(path)) onOpenFile(path)
      else if (place) store.state.tabs.find(tab => tab.state.path === path)?.goTo(place)
    } catch (error) {
      toast.error(t('sonjjFiles.openFailed'), { description: errorText(error) })
    }
  }, [store, onOpenFile, t])
}

/** Look at the disk again when it may have changed: on return to the window or the server, as an agent starts or ends a turn, and after what it does meanwhile. */
export function useDiskChanges(store: FilesStore | null) {
  const sessions = useAtomValue(sessionMetaMapAtom)
  const working = React.useMemo(() => [...sessions.values()].filter(session => session.isProcessing).map(session => session.id).join(), [sessions])
  React.useEffect(() => { void store?.refresh() }, [store, working])
  React.useEffect(() => {
    if (!store) return
    const refresh = () => void store.refresh()
    // Those of other workspaces too: what they could not save on leaving is kept there
    const save = () => void saveAllFiles()
    const stopListening = window.electronAPI.onReconnected(refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener('blur', save)
    window.addEventListener('beforeunload', save)
    return () => {
      stopListening()
      window.removeEventListener('focus', refresh)
      window.removeEventListener('blur', save)
      window.removeEventListener('beforeunload', save)
    }
  }, [store])
  const known = React.useRef(sessions)
  known.current = sessions
  React.useEffect(() => {
    if (!store) return
    const { ask, stop } = paced(() => void store.glance())
    const stopListening = window.electronAPI.onSessionEvent(event => {
      if (event.type === 'tool_result' && mayChangeFiles(event.toolName) && known.current.has(event.sessionId)) ask()
    })
    return () => {
      stopListening()
      stop()
    }
  }, [store])
}
