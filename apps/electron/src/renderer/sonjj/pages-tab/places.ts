import { useRef } from 'react'
import type { LoadedPage } from '@craft-agent/shared/pages/types'
import type { SidebarTab } from '../automation-runs'
import { pageToReopen, type LastPage } from './last-page'

/** The open tab: the one the view on screen belongs to, else (Sources, Skills, Settings) the one that was open. */
export function useSidebarTab(tabOfView: SidebarTab | null): SidebarTab {
  const last = useRef<SidebarTab>('home')
  if (tabOfView) last.current = tabOfView
  return last.current
}

/** The page the Pages tab opens: the one it showed last, undefined for the library. */
export function useLastPage(
  workspaceId: string | null | undefined,
  onPages: boolean,
  slug: string | undefined,
  pages: readonly LoadedPage[],
): string | undefined {
  const last = useRef<LastPage | null>(null)
  if (onPages) last.current = { workspaceId, slug }
  return pageToReopen(last.current, workspaceId, pages)
}
