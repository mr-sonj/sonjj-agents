/**
 * The workspace settings this fork adds, for the workspace settings RPC: the custom, extra and
 * project skill folders, and auto working directory.
 */

import { join, relative } from 'path'
import { getWorkspaceOrThrow } from '@craft-agent/server-core/handlers'
import type { WorkspaceConfig } from '@craft-agent/shared/workspaces'
import type { HandlerDeps } from '../../handlers/handler-deps'
import { isValidDirectorySetting, savedExtraSkillDirs, validateExtraSkillDirs } from '../../utils/path-validation'

/** This fork's part of what SETTINGS_GET returns. */
export async function readForkSettings(config: WorkspaceConfig | null, rootPath: string) {
  const { getWorkspaceSkillsPath, getWorkspaceSourcesPath, findProjectSkillsPaths } = await import('@craft-agent/shared/workspaces')
  // Looked for again each time the page loads, so new projects show up
  const scanRoot = config?.defaults?.scanProjectSkills === true ? config.defaults.workingDirectory : undefined
  return {
    skillsDirectory: config?.defaults?.skillsDirectory ? getWorkspaceSkillsPath(rootPath) : undefined,
    sourcesDirectory: config?.defaults?.sourcesDirectory ? getWorkspaceSourcesPath(rootPath) : undefined,
    extraSkillDirs: savedExtraSkillDirs(config?.defaults?.extraSkillDirs),
    scanProjectSkills: config?.defaults?.scanProjectSkills === true,
    projectSkillDirs: scanRoot ? findProjectSkillsPaths(scanRoot).map(dir => relative(scanRoot, dir)) : undefined,
    // Only a stored `true` is on (a hand-written "true" is not)
    autoWorkingDirectory: config?.autoWorkingDirectory === true,
    autoWorkingDirectorySuggest: config?.autoWorkingDirectorySuggest !== false,
    ...(await readAutoWorkingDirectoryCandidates(config)),
  }
}

/** Save a setting this fork adds. `false`: not one of them, nothing was done. */
export async function saveForkSetting(workspaceId: string, key: string, value: unknown, deps: HandlerDeps): Promise<boolean> {
  switch (key) {
    case 'autoWorkingDirectory':
    case 'autoWorkingDirectorySuggest':
      await saveAutoWorkingDirectorySwitch(workspaceId, key, value, deps)
      return true
    case 'skillsDirectory':
    case 'sourcesDirectory':
    case 'extraSkillDirs':
    case 'scanProjectSkills':
      await saveSkillFolderSetting(workspaceId, key, value, deps)
      return true
    default:
      return false
  }
}

type SkillFolderKey = 'skillsDirectory' | 'sourcesDirectory' | 'extraSkillDirs' | 'scanProjectSkills'

async function saveSkillFolderSetting(workspaceId: string, key: SkillFolderKey, value: unknown, deps: HandlerDeps): Promise<void> {
  const workspace = getWorkspaceOrThrow(workspaceId)
  const { loadWorkspaceConfig, saveWorkspaceConfig, getWorkspaceSkillsPath, getWorkspaceSourcesPath } = await import('@craft-agent/shared/workspaces')

  let directory: string | undefined
  if (key === 'skillsDirectory' || key === 'sourcesDirectory') {
    // An empty custom skills/sources folder means "use the default"
    const trimmed = typeof value === 'string' ? value.trim() : value
    directory = trimmed === '' || trimmed === null || trimmed === undefined ? undefined : String(trimmed)
    // Checked when clearing too: the default folder may be the one the other setting uses
    const [defaultDirectory, otherDirectory] = key === 'skillsDirectory'
      ? [join(workspace.rootPath, 'skills'), getWorkspaceSourcesPath(workspace.rootPath)]
      : [join(workspace.rootPath, 'sources'), getWorkspaceSkillsPath(workspace.rootPath)]
    const validation = isValidDirectorySetting(directory, defaultDirectory, workspace.rootPath, otherDirectory)
    if (!validation.valid) throw new Error(validation.reason!)
  }

  const config = loadWorkspaceConfig(workspace.rootPath)
  if (!config) throw new Error(`Failed to load workspace config: ${workspaceId}`)

  if (key === 'extraSkillDirs') {
    // Entries already saved are kept even if their folder is gone; new ones must match a folder
    const validation = validateExtraSkillDirs(value, workspace.rootPath, savedExtraSkillDirs(config.defaults?.extraSkillDirs))
    if (!validation.valid) throw new Error(validation.reason!)
    config.defaults = { ...config.defaults, extraSkillDirs: validation.dirs }
  } else if (key === 'scanProjectSkills') {
    if (typeof value !== 'boolean') throw new Error('scanProjectSkills must be true or false')
    // Stored as `true`, removed when off
    const { scanProjectSkills: _off, ...rest } = config.defaults ?? {}
    config.defaults = value ? { ...rest, scanProjectSkills: true } : rest
  } else {
    config.defaults = { ...config.defaults, [key]: directory }
  }
  saveWorkspaceConfig(workspace.rootPath, config)

  // Re-point the config watcher now so the skills/sources lists update right away
  deps.sessionManager.refreshWorkspaceDirectoryPaths(workspace.rootPath)
  const logged = key === 'extraSkillDirs' || key === 'scanProjectSkills' ? value : directory
  deps.platform.logger.info(`Workspace setting updated: ${key} = ${JSON.stringify(logged)}`)
}

/**
 * The folders auto working directory may move a session to (those holding an AGENTS.md below the
 * working directory), as the model sees them, for the settings page: only while the switch is on,
 * since finding them reads the folders.
 */
async function readAutoWorkingDirectoryCandidates(config: { autoWorkingDirectory?: unknown; defaults?: { workingDirectory?: string } } | null | undefined) {
  const root = config?.defaults?.workingDirectory
  if (config?.autoWorkingDirectory !== true || !root) return {}
  const { describeFoundFolder, findAgentsFolders, folderCandidates } = await import('../../decisions/cwd-router')
  // Looked for again each time the page loads, so new folders show up
  const folders = findAgentsFolders(root, { fresh: true })
  // Only those the router offers (it leaves out reserved names and keeps at most MAX_CANDIDATES)
  const offered = new Set(folderCandidates(folders).map(candidate => candidate.key))
  return {
    autoWorkingDirectoryCandidates: folders
      .filter(folder => offered.has(folder.key))
      .map(folder => ({ path: folder.key, summary: describeFoundFolder(folder), skills: folder.skills })),
  }
}

/** An auto working directory switch (top-level in config.json): stored only when it is not the default (off; suggestions: on). */
async function saveAutoWorkingDirectorySwitch(workspaceId: string, key: 'autoWorkingDirectory' | 'autoWorkingDirectorySuggest', value: unknown, deps: HandlerDeps): Promise<void> {
  if (typeof value !== 'boolean') throw new Error(`${key} must be true or false`)
  const workspace = getWorkspaceOrThrow(workspaceId)
  const { loadWorkspaceConfig, saveWorkspaceConfig } = await import('@craft-agent/shared/workspaces')
  const config = loadWorkspaceConfig(workspace.rootPath)
  if (!config) throw new Error(`Failed to load workspace config: ${workspaceId}`)
  if (value === (key === 'autoWorkingDirectorySuggest')) delete config[key]
  else config[key] = value
  saveWorkspaceConfig(workspace.rootPath, config)
  deps.platform.logger.info(`Workspace setting updated: ${key} (${value ? 'on' : 'off'})`)
}
