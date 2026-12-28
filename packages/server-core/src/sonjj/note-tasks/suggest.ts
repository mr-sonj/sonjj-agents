/** Which project a task belongs to, for the user to agree with or change. */

import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { PlaceSuggestion } from '@craft-agent/shared/sonjj/note-tasks/types'
import { LinkFinder, linksIn } from '../files/links'
import { isWithin } from '../shared/trash'

/** The absolute folder a message is about, when something is sure enough of one */
export type Route = (message: string) => Promise<string | null>
export interface ProjectPlace { id: string; folder: string }

/** Paths written out in a message are only looked for among its first words */
const MAX_WORDS = 2000

/** `files`: those in the root, as `/folder/file`. `route` is null when nobody may be asked. */
export async function suggestPlace(root: string, projects: ProjectPlace[], request: { file: string; message: string }, files: string[], route: Route | null): Promise<PlaceSuggestion> {
  // One that is all of the root would hold every note
  const places = projects.map(({ id, folder }) => ({ id, folder: resolve(folder) }))
    .filter(({ folder }) => folder !== resolve(root))
    .sort((a, b) => b.folder.length - a.folder.length)
  const projectOf = (path: string) => places.find(({ folder }) => isWithin(path, folder))

  const note = join(root, request.file)
  const own = projectOf(note)
  if (own) return { projectId: own.id, folder: nearestAgents(dirname(note), own.folder) }

  const named = new Set(pathsIn(root, request, files).map(projectOf).filter(place => place !== undefined))
  if (named.size === 1) {
    const [{ id, folder }] = [...named] as [ProjectPlace]
    return { projectId: id, folder }
  }

  const folder = await route?.(request.message).catch(() => null) ?? null
  return { projectId: folder ? projectOf(folder)?.id ?? null : null, folder }
}

/** The closest folder with an AGENTS.md, from `folder` up to `top`, which it is when there is none. */
function nearestAgents(folder: string, top: string): string {
  for (let at = folder; at !== top && isWithin(at, top); at = dirname(at)) {
    if (existsSync(join(at, 'AGENTS.md'))) return at
  }
  return top
}

/** What the message leads to by links, and by paths written out. */
function pathsIn(root: string, { file, message }: { file: string; message: string }, files: string[]): string[] {
  const finder = new LinkFinder(root, files)
  const linked = linksIn(message).flatMap(link => finder.find(file, link) ?? []).map(path => join(root, path))
  const written = message.split(/[\s"'`()[\]<>|]+/, MAX_WORDS)
    .filter(word => word.includes('/') && !word.includes('://'))
    .map(word => resolve(root, word.replace(/[.,;:!?]+$/, '')))
    .filter(path => isWithin(path, root) && existsSync(path))
  return [...linked, ...written]
}
