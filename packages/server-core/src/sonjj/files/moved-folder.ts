/** The chats that work in a folder go along when it gets another name or place. */

import { basename, dirname, join, relative } from 'node:path'
import { realPath } from '@craft-agent/shared/sonjj/project-folders'
import { loadWorkspaceConfig, saveWorkspaceConfig } from '@craft-agent/shared/workspaces'
import type { HandlerDeps } from '../../handlers/handler-deps'
import { isWithin } from '../shared/trash'

/**
 * Asked before the folder moves, while links to it can still be followed. Gives back what then tells where
 * one of `paths` went; null for one that was not in the folder.
 */
export function followerOf(folder: string, paths: string[]): (to: string) => (path: string) => string | null {
  const places = [folder, join(realPath(dirname(folder)), basename(folder))]
  const below = new Map<string, string>()
  for (const path of new Set(paths)) {
    for (const [as, place] of [path, realPath(path)].flatMap(as => places.map(place => [as, place] as const))) {
      if (isWithin(as, place) && !below.has(path)) below.set(path, relative(place, as))
    }
  }
  return to => path => below.has(path) ? join(to, below.get(path)!) : null
}

type Sessions = Pick<HandlerDeps['sessionManager'], 'getSessions' | 'followMovedFolders'>

/** To be called before the move; what it gives back, after it with the new path. */
export function chatsFollow(folder: string, sessions: Sessions, workspaceRoots: string[]): (to: string) => void {
  const remembered = (root: string) => loadWorkspaceConfig(root)?.defaults?.lastSessionWorkingDirectory
  const paths = [...sessions.getSessions().map(session => session.workingDirectory), ...workspaceRoots.map(remembered)]
  const follower = followerOf(folder, paths.filter(path => path !== undefined))
  return to => {
    const moved = follower(to)
    sessions.followMovedFolders(moved)
    // Where the next new chat starts
    for (const root of new Set(workspaceRoots)) {
      const config = loadWorkspaceConfig(root)
      const path = config?.defaults?.lastSessionWorkingDirectory && moved(config.defaults.lastSessionWorkingDirectory)
      if (!path) continue
      config.defaults!.lastSessionWorkingDirectory = path
      saveWorkspaceConfig(root, config)
    }
  }
}
