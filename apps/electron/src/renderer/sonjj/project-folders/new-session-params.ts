import type { FilterMode, InheritedNewSessionParams } from '@/components/app-shell/inherited-filter-params'

/** The one project the chat list is filtered to; undefined with none or several. */
export function shownProject(projectFilter: ReadonlyMap<string, FilterMode>): string | undefined {
  const shown = [...projectFilter].filter(([, mode]) => mode === 'include').map(([id]) => id)
  return shown.length === 1 ? shown[0] : undefined
}

/**
 * What a new chat starts with: Craft's `inherited` params, and the project the user is looking at, which is
 * the one whose page is open, else the only one the chat list is filtered to. Craft drops that one when
 * the list is filtered by a status or label too, and the list then hides the chat it just made.
 */
export function newSessionParams(
  inherited: InheritedNewSessionParams | null,
  projectFilter: ReadonlyMap<string, FilterMode>,
  projects: ReadonlyArray<{ config: { id: string; slug: string } }>,
  openProjectSlug: string | undefined,
): InheritedNewSessionParams | null {
  const shown = shownProject(projectFilter)
  const project = projects.find(({ config }) => openProjectSlug ? config.slug === openProjectSlug : config.id === shown)?.config.id
  if (project) return { ...inherited, project }
  // The list can still be filtered to a project that is gone, which no chat can be made in
  return inherited?.project ? null : inherited
}
