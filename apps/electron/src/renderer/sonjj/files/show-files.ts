/** Bringing the tree and its search into view, from wherever the user is. */

import * as React from 'react'
import { atom, useAtomValue, useSetAtom } from 'jotai'
import { isSessionsNavigation, useNavigationState } from '@/contexts/NavigationContext'
import { navigate, routes } from '@/lib/navigate'
import { filesShownAtom } from './list-tab'

/** Goes up with each request, for the app to bring its list column back */
const requestsAtom = atom(0)

/** On the way to the sessions for the files or the checklist there: another list picked there would show the chats */
let isArriving = false

/** Right before going there */
export function arriveForTab(): void {
  isArriving = true
}

/** Asked once per change of place. */
export function arrivesForFiles(): boolean {
  const was = isArriving
  isArriving = false
  return was
}

/** `isCompact`: the list and the chat take turns, so a chat has to go. */
export function useShowFiles(isCompact: boolean): () => void {
  const setShown = useSetAtom(filesShownAtom)
  const request = useSetAtom(requestsAtom)
  const navState = useNavigationState()
  const hasList = isSessionsNavigation(navState) && navState.viewMode !== 'board' && !(isCompact && navState.details)
  return React.useCallback(() => {
    setShown(true)
    request(count => count + 1)
    if (hasList) return
    arriveForTab()
    navigate(routes.view.allSessions(), { skipAutoSelect: isCompact })
  }, [setShown, request, hasList, isCompact])
}

/** For the app: `show` brings the list column back when it is hidden. */
export function useFilesRequested(show: () => void) {
  const requests = useAtomValue(requestsAtom)
  const latest = React.useRef(show)
  latest.current = show
  const seen = React.useRef(requests)
  React.useEffect(() => {
    if (seen.current === requests) return
    seen.current = requests
    latest.current()
  }, [requests])
}
