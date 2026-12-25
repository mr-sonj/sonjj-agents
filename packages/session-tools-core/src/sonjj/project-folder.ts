/**
 * Projects that keep their content in a folder of the user's own (`contentInWorkingDirectory` in the
 * project's config.json): the guide, memory, assets and skills live there, and the app's data folder
 * holds only the config. The one resolver of that folder, for @craft-agent/shared and for session
 * tools running in a subprocess.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expandWorkspaceDirPath } from '../workspace-dirs.ts';

/** Below a project's folder, as below any working directory. */
export const PROJECT_SKILLS_SUBFOLDER = join('.agents', 'skills');

export interface ProjectFolderFields {
  id?: unknown;
  workingDirectory?: unknown;
  /** Only `true` is on */
  contentInWorkingDirectory?: unknown;
}

/** The folder holding the project's content, or undefined for a project kept in the data folder. */
export function contentFolderOf(config: ProjectFolderFields | null | undefined, workspaceRoot: string): string | undefined {
  if (config?.contentInWorkingDirectory !== true) return undefined;
  if (typeof config.workingDirectory !== 'string' || !config.workingDirectory.trim()) return undefined;
  return expandWorkspaceDirPath(config.workingDirectory, workspaceRoot);
}

/** Every project's config, read as it is on disk. Never throws. */
function readProjectConfigs(workspaceRoot: string): ProjectFolderFields[] {
  const projectsDir = join(workspaceRoot, 'projects');
  let slugs: string[];
  try {
    slugs = readdirSync(projectsDir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
  } catch {
    return [];
  }
  return slugs.flatMap(slug => {
    try {
      const config = JSON.parse(readFileSync(join(projectsDir, slug, 'config.json'), 'utf-8').replace(/^\uFEFF/, '')) as ProjectFolderFields | null;
      return config ? [config] : [];
    } catch {
      // Not a project, or a broken config: look at the others
      return [];
    }
  });
}

/** The content folder of the project with this id. Never throws; undefined when there is none. */
export function resolveProjectContentFolder(workspaceRoot: string, projectId: string | undefined): string | undefined {
  if (!projectId) return undefined;
  return contentFolderOf(readProjectConfigs(workspaceRoot).find(config => config.id === projectId), workspaceRoot);
}

/** The content folders of all projects of the workspace. Never throws. */
export function listProjectContentFolders(workspaceRoot: string): string[] {
  return readProjectConfigs(workspaceRoot).flatMap(config => contentFolderOf(config, workspaceRoot) ?? []);
}
