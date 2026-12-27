/**
 * Projects kept in folders of the user's own: making one, and what its page shows. The folders themselves
 * are read and made in @craft-agent/shared/sonjj/project-folders.
 */

import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { createProject, loadProject, loadWorkspaceProjects, loadProjectConfig, type ProjectConfig } from '@craft-agent/shared/projects'
import { loadSkillsOfFolder } from '@craft-agent/shared/skills'
import { contentFolderOf, listAssetFolders, prepareProjectFolder, previewProjectFolder, readProjectGuide, realPath } from '@craft-agent/shared/sonjj/project-folders'
import type { ProjectFolderInfo, ProjectFolderPreview } from '@craft-agent/shared/sonjj/project-folders/types'
import { loadWorkspaceConfig } from '@craft-agent/shared/workspaces'
import { folderSharedWith } from './remove-folder'

export { foldersInUse } from './remove-folder'

/** Where the dialog starts: next to the newest project in a folder, else the workspace's working directory. */
export function defaultProjectLocation(workspaceRoot: string): string | null {
  const newest = loadWorkspaceProjects(workspaceRoot)
    .filter(project => project.contentFolder && !project.contentFolderMissing)
    .sort((a, b) => b.config.createdAt - a.config.createdAt)[0]
  return newest?.contentFolder ? dirname(newest.contentFolder) : loadWorkspaceConfig(workspaceRoot)?.defaults?.workingDirectory ?? null
}

export function previewProject(workspaceRoot: string, name: string, location: string): ProjectFolderPreview {
  // `~` is the home of the server, which the app cannot know
  const parent = location.trim().replace(/^~(?=$|[\\/])/, () => homedir())
  return previewProjectFolder(parent, name, loadWorkspaceProjects(workspaceRoot).flatMap(project => project.contentFolder ?? []))
}

const PROBLEMS: Record<NonNullable<ProjectFolderPreview['problem']>, string> = {
  location: 'Folder not found',
  name: 'Not a usable name',
  unusable: 'Cannot be used as a project folder',
  used: 'Another project already uses this folder',
}

/** Make a project in its own folder in `location`: a new folder, or one that is there, completed when it has no AGENTS.md. */
export function createProjectInFolder(workspaceRoot: string, name: string, location: string): ProjectConfig {
  const { path, problem } = previewProject(workspaceRoot, name, location)
  if (problem) throw new Error(`${PROBLEMS[problem]}: ${problem === 'name' ? name : path}`)
  prepareProjectFolder(path, name.trim())
  return createProject(workspaceRoot, { name: name.trim(), workingDirectory: path, contentInWorkingDirectory: true })
}

/** Throws when `patch` would move the project to a folder that is not there, or that another project keeps its content in: they would share memory and assets. */
export function assertFolderFree(workspaceRoot: string, slug: string, patch: Partial<ProjectConfig>): void {
  const config = loadProjectConfig(workspaceRoot, slug)
  const folder = config && contentFolderOf({ ...config, ...patch }, workspaceRoot)
  if (!folder || folder === contentFolderOf(config, workspaceRoot)) return
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`${PROBLEMS.location}: ${folder}`)
  const used = loadWorkspaceProjects(workspaceRoot)
    .some(other => other.config.id !== config.id && other.contentFolder && realPath(other.contentFolder) === realPath(folder))
  if (used) throw new Error(`${PROBLEMS.used}: ${folder}`)
}

export function projectFolderInfo(workspaceRoot: string, slug: string): ProjectFolderInfo | null {
  const folder = loadProject(workspaceRoot, slug)?.contentFolder
  if (!folder) return null
  return {
    guide: readProjectGuide(folder),
    skills: loadSkillsOfFolder(folder)
      .map(skill => ({ slug: skill.slug, name: skill.metadata.name, description: skill.metadata.description, path: join(skill.path, 'SKILL.md') }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    assetFolders: listAssetFolders(folder).map(name => ({ name, path: join(folder, 'assets', name) })),
    sharedWith: folderSharedWith(workspaceRoot, slug) ?? undefined,
  }
}
