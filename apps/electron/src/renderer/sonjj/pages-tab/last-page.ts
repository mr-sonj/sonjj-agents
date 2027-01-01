import type { LoadedPage } from '@craft-agent/shared/pages/types'

/** What the Pages tab showed last. No slug: the library. */
export interface LastPage {
  workspaceId: string | null | undefined
  slug?: string
}

/** The page to open again, if the workspace still has it. */
export function pageToReopen(
  last: LastPage | null,
  workspaceId: string | null | undefined,
  pages: readonly Pick<LoadedPage, 'config'>[],
): string | undefined {
  if (!last?.slug || last.workspaceId !== workspaceId) return undefined
  return pages.some(page => page.config.slug === last.slug) ? last.slug : undefined
}
