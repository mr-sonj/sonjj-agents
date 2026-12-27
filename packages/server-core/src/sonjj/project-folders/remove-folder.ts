/** Taking a project's own folder away with the project: always to the trash, so it can be put back. */

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { getWorkspaces } from '@craft-agent/shared/config'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'
import { getWorkspaceProjectsPath, loadProject, loadWorkspaceProjects } from '@craft-agent/shared/projects'
import { realPath } from '@craft-agent/shared/sonjj/project-folders'
import { getWorkspaceExtraSkillsPathGroups, getWorkspaceSkillsPath, getWorkspaceSourcesPath, loadWorkspaceConfig } from '@craft-agent/shared/workspaces'
import { isWithin, trashFromShell, type MoveToTrash } from '../shared/trash'

/** The folders these workspaces work in, load from, or have projects in. */
export function foldersInUse(workspaceRoots: string[], exceptProject?: string): string[] {
  return [...new Set(workspaceRoots)].flatMap(root => [
    root,
    loadWorkspaceConfig(root)?.defaults?.workingDirectory,
    getWorkspaceSkillsPath(root),
    getWorkspaceSourcesPath(root),
    ...getWorkspaceExtraSkillsPathGroups(root).listed,
    // Loading makes the folder when it is missing: not in a workspace that was deleted or is on a drive not mounted
    ...(existsSync(getWorkspaceProjectsPath(root)) ? loadWorkspaceProjects(root) : [])
      .filter(project => project.config.id !== exceptProject)
      .map(project => project.contentFolder ?? project.config.workingDirectory),
  ]).flatMap(path => path ? [path.replace(/^~(?=$|[\\/])/, () => homedir())] : [])
}

/**
 * What else would go with the project's folder: the home folder, the app's data, a folder a
 * workspace works in or loads skills or sources from, or another project. Null when only the project is in it.
 */
export function folderSharedWith(workspaceRoot: string, slug: string, workspaceRoots = getWorkspaces().map(w => w.rootPath)): string | null {
  const project = loadProject(workspaceRoot, slug)
  if (!project?.contentFolder) return null
  const folder = realPath(project.contentFolder)
  const others = foldersInUse([workspaceRoot, ...workspaceRoots], project.config.id)
  return [homedir(), CONFIG_DIR, ...others].find(path => isWithin(realPath(path), folder)) ?? null
}

/** Move the project's folder to the trash; throws, with the folder still there, when it cannot. */
export async function trashProjectFolder(
  workspaceRoot: string,
  slug: string,
  trash: MoveToTrash = trashFromShell,
  workspaceRoots?: string[],
): Promise<void> {
  const project = loadProject(workspaceRoot, slug)
  if (!project?.contentFolder || project.contentFolderMissing) throw new Error('The project has no folder to delete')
  const shared = folderSharedWith(workspaceRoot, slug, workspaceRoots)
  if (shared) throw new Error(`The folder is also used for ${shared}`)
  await trash(project.contentFolder)
}
