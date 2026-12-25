/**
 * Projects in folders of the user's own: finding, creating and reading them. Which folder a project
 * uses is settled in session-tools-core (`contentFolderOf`), so every process agrees on it.
 */

import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'fs';
import { isAbsolute, join, sep } from 'path';
import { isDirectorySafe, isFileSafe } from '../../utils/files.ts';
import type { ProjectFolderPreview, ProjectGuide } from './types.ts';

import { parseFrontmatter } from '@craft-agent/session-tools-core/frontmatter';
import { PROJECT_SKILLS_SUBFOLDER } from '@craft-agent/session-tools-core/project-folder';
export { contentFolderOf, listProjectContentFolders, resolveProjectContentFolder, PROJECT_SKILLS_SUBFOLDER } from '@craft-agent/session-tools-core/project-folder';
export type * from './types.ts';

/** How much of AGENTS.md is read, for the project's page and its description. */
export const PROJECT_GUIDE_MAX_CHARS = 64 * 1024;

const GUIDE_NAME = 'agents.md';

function guidePath(folder: string): string | null {
  try {
    const name = readdirSync(folder).find(entry => entry.toLowerCase() === GUIDE_NAME);
    // A link to a pipe or a device would block or never end
    return name && isFileSafe(join(folder, name)) ? join(folder, name) : null;
  } catch {
    return null;
  }
}

/** The folder's AGENTS.md, or null when there is none. */
export function readProjectGuide(folder: string, maxChars: number = PROJECT_GUIDE_MAX_CHARS): ProjectGuide | null {
  const path = guidePath(folder);
  if (!path) return null;
  try {
    const text = readFileSync(path, 'utf-8').replace(/^\uFEFF/, '');
    return { path, content: text.slice(0, maxChars), truncated: text.length > maxChars };
  } catch {
    return null;
  }
}

/** `description` in the frontmatter of the folder's AGENTS.md. */
export function readProjectDescription(folder: string): string | undefined {
  const guide = readProjectGuide(folder);
  if (!guide) return undefined;
  try {
    const description: unknown = parseFrontmatter(guide.content).data.description;
    return typeof description === 'string' && description.trim() ? description.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** The path with its links followed, or as it is when nothing is there. */
export function realPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

/** Names of the folders in the project's `assets/`, without hidden ones. */
export function listAssetFolders(folder: string): string[] {
  try {
    return readdirSync(join(folder, 'assets'), { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(entry => entry.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

// ── Making a project folder ──────────────────────────────────────────────

/** What a project folder starts with; a folder comes before what is in it. */
const PARTS: ReadonlyArray<{ path: string; folder: boolean }> = [
  { path: 'AGENTS.md', folder: false },
  { path: '.agents', folder: true },
  { path: PROJECT_SKILLS_SUBFOLDER, folder: true },
  { path: join('.agents', 'sources'), folder: true },
  { path: 'assets', folder: true },
];

/** The sections every project answers, for the user or the agent to fill in. */
const GUIDE_SECTIONS = [
  'Overview', 'Goals and measures', 'Scope', 'Current state', 'Folder structure', 'Workflow',
  'Sources of truth and tools', 'Rules', 'Key documents and results',
];

function newGuide(name: string): string {
  const sections = GUIDE_SECTIONS.map((title, index) => `## ${index + 1}. ${title}\n\nNot defined yet.\n`).join('\n');
  return `---\ntitle: ${JSON.stringify(name)}\ndescription: ""\nstatus: active\n---\n# ${name}\n\n${sections}`;
}

/** The parts the folder lacks. What is there stays, whatever it is; a linked folder is not looked into. */
function missingParts(folder: string): typeof PARTS {
  const closed: string[] = [];
  return PARTS.filter(part => {
    if (closed.some(path => part.path.startsWith(path + sep))) return false;
    if (!part.folder) return guidePath(folder) === null;
    const there = lstatSync(join(folder, part.path), { throwIfNoEntry: false });
    if (there && !there.isDirectory()) closed.push(part.path);
    return !there;
  });
}

/** An entry named AGENTS.md that cannot be read as a file (a folder, a broken link): not for the app to sort out. */
function hasUnusableGuide(folder: string): boolean {
  try {
    return guidePath(folder) === null && readdirSync(folder).some(name => name.toLowerCase() === GUIDE_NAME);
  } catch {
    return true;
  }
}

/** A project's name as a folder name: lower case, no accents, dashes for spaces. Empty when nothing is left. */
export function toFolderName(name: string): string {
  return name
    .normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}@._-]+/gu, '-')
    .replace(/^[.-]+/, '')
    .slice(0, 100)
    .replace(/[.-]+$/, '');
}

/** The folder in `parent` a project of this name goes to: one that is there under that very name, else its folder name. */
function folderNameIn(parent: string, name: string): string {
  const typed = name.trim();
  if (typed && !typed.startsWith('.') && !/[\\/]/.test(typed) && isDirectorySafe(join(parent, typed))) {
    const names = readdirSync(parent);
    // As it is written on disk, where upper and lower case may be the same
    return names.find(entry => entry === typed) ?? names.find(entry => entry.toLowerCase() === typed.toLowerCase()) ?? typed;
  }
  return toFolderName(typed);
}

/** What making a project of this name in `parent` would do. Changes nothing. */
export function previewProjectFolder(parent: string, name: string, usedFolders: readonly string[]): ProjectFolderPreview {
  const none = { exists: false, adds: [] };
  if (!isAbsolute(parent) || !isDirectorySafe(parent)) return { ...none, path: parent, problem: 'location' };
  const folderName = folderNameIn(parent, name);
  if (!folderName) return { ...none, path: parent, problem: 'name' };
  const path = join(parent, folderName);
  if (!lstatSync(path, { throwIfNoEntry: false })) return { ...none, path };
  if (!isDirectorySafe(path) || hasUnusableGuide(path)) return { ...none, path, exists: true, problem: 'unusable' };
  if (usedFolders.some(used => realPath(used) === realPath(path))) return { ...none, path, exists: true, problem: 'used' };
  return { path, exists: true, adds: guidePath(path) ? [] : outermost(missingParts(path)) };
}

/** The added paths without those inside another added folder; folders end in `/`. */
function outermost(parts: typeof PARTS): string[] {
  const folders = parts.filter(part => part.folder).map(part => part.path + sep);
  return parts
    .filter(part => !folders.some(folder => part.path.startsWith(folder)))
    .map(part => (part.folder ? `${part.path}/` : part.path));
}

/**
 * Make `folder` a project folder. One with an AGENTS.md is left as it is; a new one, or one without,
 * gets the parts it lacks. Nothing in it is changed or replaced.
 */
export function prepareProjectFolder(folder: string, title: string): void {
  if (!isDirectorySafe(folder)) mkdirSync(folder);
  if (guidePath(folder)) return;
  for (const part of missingParts(folder)) {
    const target = join(folder, part.path);
    try {
      if (part.folder) mkdirSync(target);
      // Never over a file that turned up meanwhile
      else writeFileSync(target, newGuide(title), { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

/** Throws unless the project's folder is there: writing would otherwise make an empty one in its place. */
export function assertProjectFolder(folder: string): void {
  try {
    if (isDirectorySafe(folder) || lstatSync(folder).isDirectory()) return;
  } catch {
    // Reported below
  }
  throw new Error(`Project folder not found: ${folder}`);
}
