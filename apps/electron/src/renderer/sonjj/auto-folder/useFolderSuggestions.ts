import { useEffect, useRef, useState } from 'react'
import type { FileAttachment } from '../../../shared/types'
import { WORKSPACE_SETTINGS_CHANGED_EVENT } from '@/context/AppShellContext'
import { createSuggestionLoader, type SuggestionLoader, type SuggestionState } from './suggestion-loader'

const NONE: SuggestionState = { suggestions: null, pending: false }

/** Folder suggestions for the message a new chat is writing; none while `enabled` is off. */
export function useFolderSuggestions({ sessionId, enabled, text, attachments }: {
  sessionId?: string
  enabled: boolean
  text: string
  attachments: readonly FileAttachment[]
}): SuggestionState {
  const [state, setState] = useState(NONE)
  const loaderRef = useRef<SuggestionLoader | null>(null)
  const isOn = enabled && !!sessionId && typeof window.electronAPI?.suggestFolders === 'function'

  useEffect(() => {
    setState(NONE)
    if (!isOn || !sessionId) return
    const loader = createSuggestionLoader({ ask: draft => window.electronAPI.suggestFolders(sessionId, draft), onChange: setState })
    loaderRef.current = loader
    // Also sent when the folder stays the same path: picking the root for a chat already there
    const offSessionEvent = window.electronAPI.onSessionEvent(event => {
      if (event.type === 'working_directory_changed' && event.sessionId === sessionId) loader.reload()
    })
    window.addEventListener(WORKSPACE_SETTINGS_CHANGED_EVENT, loader.reload)
    return () => {
      loaderRef.current = null
      loader.dispose()
      offSessionEvent()
      window.removeEventListener(WORKSPACE_SETTINGS_CHANGED_EVENT, loader.reload)
    }
  }, [isOn, sessionId])

  // After the effect above, so a new loader gets the draft at once
  useEffect(() => {
    loaderRef.current?.update({
      text,
      attachments: attachments.map(({ name, path, type }) => ({ name, path, type })),
    })
  }, [isOn, sessionId, text, attachments])

  return isOn ? state : NONE
}
