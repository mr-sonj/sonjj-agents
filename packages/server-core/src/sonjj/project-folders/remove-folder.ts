/** Taking a project's own folder away with the project: always to the trash, so it can be put back. */

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { getWorkspaces } from '@craft-agent/shared/config'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'
import { getWorkspaceProjectsPath, loadProject, loadWorkspaceProjects } from '@craft-agent/shared/projects'
import { realPath } from '@craft-agent/shared/sonjj/project-folders'
import { getWorkspaceExtraSkillsPathGroups, getWorkspaceSkillsPath, getWorkspaceSourcesPath, loadWorkspaceConfig } from '@craft-agent/shared/workspaces'

export type TrashFolder = (path: string) => Promise<void>

/** `path` is `folder` or in it. */
function isWithin(path: string, folder: string): boolean {
  const below = relative(folder, path)
  return below === '' || (below !== '..' && !below.startsWith(`..${sep}`) && !isAbsolute(below))
}

/**
 * What else would go with the project's folder: the home folder, the app's data, a folder a
 * workspace works in or loads skills or sources from, or another project. Null when only the project is in it.
 */
export function folderSharedWith(workspaceRoot: string, slug: string, workspaceRoots = getWorkspaces().map(w => w.rootPath)): string | null {
  const project = loadProject(workspaceRoot, slug)
  if (!project?.contentFolder) return null
  const folder = realPath(project.contentFolder)
  const roots = [...new Set([workspaceRoot, ...workspaceRoots])]
  const others = roots.flatMap(root => [
    root,
    loadWorkspaceConfig(root)?.defaults?.workingDirectory,
    getWorkspaceSkillsPath(root),
    getWorkspaceSourcesPath(root),
    ...getWorkspaceExtraSkillsPathGroups(root).listed,
    // Loading makes the folder when it is missing: not in a workspace that was deleted or is on a drive not mounted
    ...(existsSync(getWorkspaceProjectsPath(root)) ? loadWorkspaceProjects(root) : [])
      .filter(other => other.config.id !== project.config.id)
      .map(other => other.contentFolder ?? other.config.workingDirectory),
  ])
  return [homedir(), CONFIG_DIR, ...others].find(path => !!path && isWithin(realPath(path), folder)) ?? null
}

/** For a server without a desktop. Never falls back to deleting for good. */
const trashFromShell: TrashFolder = async path => {
  const run = promisify(execFile)
  if (process.platform === 'darwin') await run('/usr/bin/trash', ['-s', path])
  else if (process.platform === 'linux') await run('gio', ['trash', '--', path])
  else throw new Error('This server cannot move folders to the trash')
}

/** Move the project's folder to the trash; throws, with the folder still there, when it cannot. */
export async function trashProjectFolder(
  workspaceRoot: string,
  slug: string,
  trash: TrashFolder = trashFromShell,
  workspaceRoots?: string[],
): Promise<void> {
  const project = loadProject(workspaceRoot, slug)
  if (!project?.contentFolder || project.contentFolderMissing) throw new Error('The project has no folder to delete')
  const shared = folderSharedWith(workspaceRoot, slug, workspaceRoots)
  if (shared) throw new Error(`The folder is also used for ${shared}`)
  await trash(project.contentFolder)
}
