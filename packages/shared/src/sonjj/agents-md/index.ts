/**
 * The context files (AGENTS.md, CLAUDE.md) the system prompt lists: three levels, the workspace's
 * working directory, the parent folder and the session's working directory, instead of Craft's
 * list of the folder's subtree.
 */

import { readdirSync, statSync } from 'fs';
import { dirname, isAbsolute, join, relative, resolve } from 'path';
import { findGitRepositoryRoot } from '../../prompts/developer-context.ts';
import { escapePromptXmlAttr, sanitizePromptLine } from '../../prompts/prompt-sanitize.ts';
import { loadWorkspaceConfig } from '../../workspaces/storage.ts';

const PROJECT_CONTEXT_FILES_TAGS = ['project_context_files'] as const;

function isSameOrChildPath(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

type ProjectContextDirectoryLabel = 'context root' | 'repository root' | 'parent context' | 'working directory';

/**
 * Directories whose context files apply to the selected working directory, root first:
 * at most 3 levels, the root, the selection's parent and the selection; folders between
 * the root and the parent are skipped so deep trees stay short. The root is the context
 * root, also when the selection lies outside it; without one it is the selection's git
 * repository root, else the selection itself.
 */
function getProjectContextSearchDirectories(
  workingDirectory: string,
  contextRootPath?: string,
): Array<{ directory: string; label: ProjectContextDirectoryLabel }> {
  const selectedDir = resolve(workingDirectory);
  const rootDir = contextRootPath ? resolve(contextRootPath) : undefined;
  const gitRoot = findGitRepositoryRoot(selectedDir) ?? undefined;
  const baseDir = rootDir ?? gitRoot ?? selectedDir;

  const chain = [baseDir];
  if (selectedDir !== baseDir) {
    const parentDir = dirname(selectedDir);
    if (parentDir !== baseDir && parentDir !== selectedDir) chain.push(parentDir);
    chain.push(selectedDir);
  }

  return chain.map((directory) => ({
    directory,
    label: directory === selectedDir
      ? 'working directory'
      : directory === rootDir
        ? 'context root'
        : directory === gitRoot
          ? 'repository root'
          : 'parent context',
  }));
}

/**
 * The context files of one directory, AGENTS.md first, from a single directory read.
 * When the engine reads this directory and loads its CLAUDE.md itself, that file is left
 * out, and so is an AGENTS.md that is the same file. The engine opens the exact name
 * CLAUDE.md, so on a case-sensitive file system a claude.md is not loaded and stays
 * listed. A CLAUDE.md that is the same file as the AGENTS.md beside it is listed once.
 */
function findContextFilesInDirectory(directory: string, engineReadsDirectory: boolean): string[] {
  let entries: string[];
  try {
    entries = readdirSync(directory);
  } catch {
    return [];
  }

  const agentsFile = entries.find((name) => name.toLowerCase() === 'agents.md');
  const claudeFile = entries.find((name) => name.toLowerCase() === 'claude.md');
  const engineLoadsClaudeFile = engineReadsDirectory && claudeFile !== undefined &&
    (claudeFile === 'CLAUDE.md' || isSameFile(join(directory, claudeFile), join(directory, 'CLAUDE.md')));
  if (agentsFile && claudeFile && isSameFile(join(directory, agentsFile), join(directory, claudeFile))) {
    return engineLoadsClaudeFile ? [] : [agentsFile];
  }

  const files: string[] = [];
  if (agentsFile) files.push(agentsFile);
  if (claudeFile && !engineLoadsClaudeFile) files.push(claudeFile);
  return files;
}

/**
 * Whether two paths open the same file: through links, and through a case alias on a
 * case-insensitive file system. Compares device and inode, since Node's realpathSync
 * keeps the casing it was given while Bun's returns the casing on disk.
 */
function isSameFile(a: string, b: string): boolean {
  try {
    const statA = statSync(a, { bigint: true });
    const statB = statSync(b, { bigint: true });
    return statA.dev === statB.dev && statA.ino === statB.ino;
  } catch {
    return false;
  }
}

/**
 * The workspace's default working directory, used as the context root. The workspace
 * root itself is Craft's storage folder, never a project, so it is not a fallback.
 */
export function workspaceContextRoot(workspaceRootPath?: string): string | undefined {
  if (!workspaceRootPath) {
    return undefined;
  }

  return loadWorkspaceConfig(workspaceRootPath)?.defaults?.workingDirectory || undefined;
}

/**
 * Get the project context files prompt section for the system prompt.
 * Lists the context files (AGENTS.md, CLAUDE.md) of each directory from
 * getProjectContextSearchDirectories() that has them.
 *
 * @param claudeEngineCwd - cwd of a Claude engine that loads CLAUDE.md files itself, from
 *   this folder and every ancestor of it; those files are already in context and left out.
 *   Undefined when nothing loads them (Pi, or the engine's loading turned off).
 * @param projectFolder - Folder of the project the session belongs to; its files are listed too, before those
 *   of the working directory, when it is not among the directories already (a task folder further down, a code repo)
 * Returns empty string if there is neither folder, or no context files found.
 */
export function contextFilesPrompt(
  workingDirectory?: string,
  contextRootPath?: string,
  claudeEngineCwd?: string,
  projectFolder?: string,
): string {
  if (!workingDirectory && !projectFolder) {
    return '';
  }

  const engineCwd = claudeEngineCwd ? resolve(claudeEngineCwd) : undefined;
  const fileLines: string[] = [];
  const directories: Array<{ directory: string; label: string }> = workingDirectory
    ? getProjectContextSearchDirectories(workingDirectory, contextRootPath)
    : [];
  if (projectFolder && !directories.some(({ directory }) => isSameFile(directory, projectFolder))) {
    directories.splice(-1, 0, { directory: projectFolder, label: 'project folder' });
  }
  for (const { directory, label } of directories) {
    const engineReadsDirectory = engineCwd !== undefined && isSameOrChildPath(directory, engineCwd);
    for (const filename of findContextFilesInDirectory(directory, engineReadsDirectory)) {
      fileLines.push(`- ${sanitizePromptLine(join(directory, filename), PROJECT_CONTEXT_FILES_TAGS)} (${label})`);
    }
  }

  if (fileLines.length === 0) {
    return '';
  }

  return `
<project_context_files${workingDirectory ? ` working_directory="${escapePromptXmlAttr(workingDirectory)}"` : ''}>
${fileLines.join('\n')}
</project_context_files>`;
}

/**
 * Whether the engine run with this env loads CLAUDE.md files itself: managed, user
 * (~/.claude/CLAUDE.md), and CLAUDE.md, .claude/CLAUDE.md, CLAUDE.local.md and
 * .claude/rules of its cwd and every ancestor (Craft leaves `settingSources` at the
 * default, which includes them). The system prompt then leaves those CLAUDE.md files
 * out of `<project_context_files>`. The engine reads CLAUDE_CODE_DISABLE_CLAUDE_MDS
 * as true for 1/true/yes/on.
 */
export function engineLoadsClaudeMd(env: NodeJS.ProcessEnv): boolean {
  const disabled = env.CLAUDE_CODE_DISABLE_CLAUDE_MDS?.trim().toLowerCase();
  return !disabled || !['1', 'true', 'yes', 'on'].includes(disabled);
}
