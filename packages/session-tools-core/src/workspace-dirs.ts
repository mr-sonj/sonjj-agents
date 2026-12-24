/**
 * Workspace skills/sources directories.
 *
 * A workspace can move its skills or sources folder with `defaults.skillsDirectory` /
 * `defaults.sourcesDirectory` in its config.json, and load skills from more folders with
 * `defaults.extraSkillDirs`, and from every project below its working directory with
 * `defaults.scanProjectSkills`. This is the only resolver for those settings:
 * @craft-agent/shared's getWorkspaceSkillsPath/getWorkspaceSourcesPath/
 * getWorkspaceExtraSkillsPaths delegate here, and session tools running in a subprocess
 * (no dependency on shared) use it directly, so every process resolves the same folders.
 */

import { opendirSync, readFileSync, realpathSync, statSync, type Dir, type Dirent } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

interface WorkspaceDirs {
  /** Identity of config.json when it was read; an edit or an atomic replace changes it. */
  stamp: string;
  skillsDirectory: string | null;
  sourcesDirectory: string | null;
  /** `extraSkillDirs` entries, expanded; whether each folder exists is checked on each lookup */
  extraSkillDirs: string[];
  /** The working directory whose projects' skills load (`scanProjectSkills`), else null */
  projectsRoot: string | null;
}

/** How deep below the working directory a project may be (`a/b/c/d` is 4). */
export const MAX_PROJECT_DEPTH = 4;
/** Folders looked into at most while finding projects (a working directory such as the home folder holds many). */
export const MAX_SCANNED_FOLDERS = 2_000;
/** Entries of one folder read at most while finding projects (an attachments folder may hold thousands of files). */
export const MAX_FOLDER_ENTRIES = 2_000;
/** The longest a look for projects may take; what it found by then is used. */
export const PROJECT_SCAN_BUDGET_MS = 250;
/** How long the projects found stay current: their skill folders are looked up on every skill lookup. */
export const PROJECT_SCAN_TTL_MS = 30_000;
/** Folders holding packages or build output, never looked into (compared in lower case). */
const SKIPPED_FOLDER_NAMES = new Set([
  'node_modules', 'bower_components', 'jspm_packages', 'vendor', 'pods', 'carthage', 'deriveddata',
  'build', 'dist', 'out', 'target', 'coverage', 'venv', 'site-packages',
]);
/** macOS packages, which look like folders (compared in lower case). */
const PACKAGE_SUFFIXES = ['.app', '.framework', '.bundle', '.photoslibrary', '.musiclibrary', '.tvlibrary', '.xcodeproj', '.xcworkspace'];

/**
 * Parsed directories per workspace root. Each lookup costs one stat of config.json, so
 * edits from any process or by hand are seen at once without explicit invalidation.
 */
const dirsCache = new Map<string, WorkspaceDirs>();

/**
 * Expand a configured directory: `~`, `~/…`, `$HOME` and `${HOME}` point at the home
 * directory, and a relative path resolves from the workspace root.
 */
export function expandWorkspaceDirPath(rawPath: string, workspaceRootPath: string): string {
  const home = homedir();
  let expanded = rawPath.trim();
  if (expanded === '~') return home;
  if (expanded.startsWith('~/')) expanded = join(home, expanded.slice(2));
  expanded = expanded.replace(/\$\{HOME\}/g, home).replace(/\$HOME(?=\/|$)/g, home);
  // resolve() also drops a trailing slash, so one folder always expands to one path
  return isAbsolute(expanded) ? resolve(expanded) : resolve(workspaceRootPath, expanded);
}

function readWorkspaceDirs(workspaceRootPath: string): WorkspaceDirs | null {
  const configPath = join(workspaceRootPath, 'config.json');
  let stamp: string;
  try {
    const stats = statSync(configPath);
    stamp = `${stats.ino}:${stats.size}:${stats.mtimeMs}`;
  } catch {
    dirsCache.delete(workspaceRootPath);
    return null;
  }

  const cached = dirsCache.get(workspaceRootPath);
  if (cached?.stamp === stamp) return cached;

  let defaults: Record<string, unknown> | undefined;
  try {
    const raw = readFileSync(configPath, 'utf-8').replace(/^﻿/, '');
    defaults = JSON.parse(raw)?.defaults;
  } catch {
    // Unreadable or half-written config: use the default folders until it changes again
  }

  const read = (value: unknown): string | null =>
    typeof value === 'string' && value.trim() ? expandWorkspaceDirPath(value, workspaceRootPath) : null;

  const extra = Array.isArray(defaults?.extraSkillDirs) ? defaults.extraSkillDirs : [];

  const dirs: WorkspaceDirs = {
    stamp,
    skillsDirectory: read(defaults?.skillsDirectory),
    sourcesDirectory: read(defaults?.sourcesDirectory),
    extraSkillDirs: extra.map(read).filter((dir): dir is string => dir !== null),
    // Only a stored `true` is on
    projectsRoot: defaults?.scanProjectSkills === true ? read(defaults?.workingDirectory) : null,
  };
  dirsCache.set(workspaceRootPath, dirs);
  return dirs;
}

/**
 * The workspace's sources folder: the custom `sourcesDirectory` if set, else {root}/sources.
 */
export function resolveSourcesDir(workspaceRootPath: string): string {
  return readWorkspaceDirs(workspaceRootPath)?.sourcesDirectory ?? join(workspaceRootPath, 'sources');
}

/**
 * The workspace's skills folder: the custom `skillsDirectory` if set, else {root}/skills.
 */
export function resolveSkillsDir(workspaceRootPath: string): string {
  return readWorkspaceDirs(workspaceRootPath)?.skillsDirectory ?? join(workspaceRootPath, 'skills');
}

/** The workspace's extra skill folders, by where they come from (see `resolveExtraSkillDirGroups`). */
export interface ExtraSkillDirGroups {
  /** Listed in `extraSkillDirs`, in that order: they rank above the global skills. */
  listed: string[];
  /** Found with `scanProjectSkills` below `projectsRoot`, by path: they rank below every other level. */
  found: string[];
  /** The working directory the projects are looked for in, or null without `scanProjectSkills`. */
  projectsRoot: string | null;
}

/**
 * The workspace's extra skill folders: those listed in `extraSkillDirs`, in that order, and, with
 * `scanProjectSkills`, the `.agents/skills` folders of the projects below the working directory (see
 * `findProjectSkillDirs`). Each folder once even when reached through a symlink (a listed one first);
 * folders that do not exist are skipped, and so are the workspace skills folder and ~/.agents/skills,
 * which load as their own levels.
 */
export function resolveExtraSkillDirGroups(workspaceRootPath: string): ExtraSkillDirGroups {
  const config = readWorkspaceDirs(workspaceRootPath);
  const projectsRoot = config?.projectsRoot ?? null;
  const listed = config?.extraSkillDirs ?? [];
  const found = projectsRoot ? findProjectSkillDirs(projectsRoot) : [];
  if (listed.length === 0 && found.length === 0) return { listed: [], found: [], projectsRoot };

  const seen = new Set(
    [resolveSkillsDir(workspaceRootPath), join(homedir(), '.agents', 'skills')].map(realDirectory),
  );
  const keep = (dir: string) => {
    const real = realDirectory(dir);
    if (real === null || seen.has(real)) return false;
    seen.add(real);
    return true;
  };
  return { listed: listed.filter(keep), found: found.filter(keep), projectsRoot };
}

/** Every extra skill folder (`resolveExtraSkillDirGroups`): the listed ones, then the ones found. */
export function resolveExtraSkillDirs(workspaceRootPath: string): string[] {
  const { listed, found } = resolveExtraSkillDirGroups(workspaceRootPath);
  return [...listed, ...found];
}

/** `child` is `parent` or below it. */
function contains(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** The folder's real path, or null when it is not an existing folder */
function realDirectory(path: string): string | null {
  try {
    const real = realpathSync.native(path);
    return statSync(real).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

// ── Project skills (`scanProjectSkills`) ─────────────────────────────────

/** Projects' skill folders per working directory, with when they were found. */
const projectScanCache = new Map<string, { at: number; dirs: string[] }>();

/** Forget the projects found, so the next lookup looks again (tests, or after a setting changes). */
export function invalidateProjectSkillDirs(): void {
  projectScanCache.clear();
}

/**
 * Folders never looked into for projects: hidden (`.git`, `.obsidian`, `.venv`), set aside (`_archive`,
 * `__pycache__`), packages and build output (`node_modules`, `vendor`, `dist`, …) and macOS packages
 * (`Photos Library.photoslibrary`).
 */
export function isSkippedProjectFolder(name: string): boolean {
  if (name.startsWith('.') || name.startsWith('_')) return true;
  const lower = name.toLowerCase();
  return SKIPPED_FOLDER_NAMES.has(lower) || PACKAGE_SUFFIXES.some(suffix => lower.endsWith(suffix));
}

/** The first `max` entries of `dir`, read one at a time (a folder may hold thousands); none when it cannot be read. */
export function readFolderEntries(dir: string, max: number = MAX_FOLDER_ENTRIES): Dirent[] {
  let handle: Dir | undefined;
  const entries: Dirent[] = [];
  try {
    handle = opendirSync(dir);
    for (let entry = handle.readSync(); entry && entries.length < max; entry = handle.readSync()) entries.push(entry);
  } catch {
    // Unreadable, or gone while being read: what was read so far
  } finally {
    try {
      handle?.closeSync();
    } catch {
      // Already closed
    }
  }
  return entries;
}

/** The entry is a folder, or a link to one. */
function isFolderEntry(dir: string, entry: Dirent): boolean {
  return entry.isDirectory() || (entry.isSymbolicLink() && realDirectory(join(dir, entry.name)) !== null);
}

export interface ProjectScanOptions {
  /** The home folder, whose `Library` is never looked into (default: the user's home). */
  homeDir?: string;
  /** Clock, for tests (default `Date.now`). */
  now?: () => number;
  /** The longest the look may take (default `PROJECT_SCAN_BUDGET_MS`). */
  budgetMs?: number;
  /** Told when the look stops early (default `console.warn`: stdout may be a subprocess's channel). */
  log?: (message: string) => void;
}

/**
 * The `.agents/skills` folders of the projects below `root`: folders holding a `.agents` folder
 * (the root's own does not count), at most `MAX_PROJECT_DEPTH` levels down, sorted by path below
 * the root. Never looks into the folders `isSkippedProjectFolder` names or the home folder's
 * `Library`, follows links to folders once (never one to the root or above it), reads at most `MAX_FOLDER_ENTRIES` entries of a folder,
 * and stops after `MAX_SCANNED_FOLDERS` folders or `PROJECT_SCAN_BUDGET_MS`, keeping what it found.
 * Found again after `PROJECT_SCAN_TTL_MS`.
 */
export function findProjectSkillDirs(root: string, options: ProjectScanOptions = {}): string[] {
  const top = resolve(root);
  const home = resolve(options.homeDir ?? homedir());
  const now = options.now ?? Date.now;
  const cached = projectScanCache.get(top);
  if (cached && now() - cached.at < PROJECT_SCAN_TTL_MS) return cached.dirs;

  const budget = options.budgetMs ?? PROJECT_SCAN_BUDGET_MS;
  const started = now();
  const found: string[] = [];
  const realTop = realDirectory(top) ?? top;
  const seen = new Set([realTop]);
  let level = [{ path: top, entries: readFolderEntries(top) }];
  let scanned = 0;
  let stoppedAfter = '';
  scan: for (let depth = 1; depth <= MAX_PROJECT_DEPTH && level.length > 0; depth++) {
    const next: typeof level = [];
    for (const parent of level) {
      for (const entry of parent.entries) {
        if (isSkippedProjectFolder(entry.name) || (entry.name === 'Library' && parent.path === home) || !isFolderEntry(parent.path, entry)) continue;
        const path = join(parent.path, entry.name);
        const real = realDirectory(path);
        // A link to the root or a folder above it would take the look out of the root (`up -> /`)
        if (!real || seen.has(real) || contains(real, realTop)) continue;
        if (scanned >= MAX_SCANNED_FOLDERS) {
          stoppedAfter = `${MAX_SCANNED_FOLDERS} folders`;
          break scan;
        }
        if (now() - started > budget) {
          stoppedAfter = `${budget} ms`;
          break scan;
        }
        scanned++;
        seen.add(real);
        const entries = readFolderEntries(path);
        const skills = join(path, '.agents', 'skills');
        if (entries.some(child => child.name === '.agents' && isFolderEntry(path, child)) && realDirectory(skills)) found.push(skills);
        next.push({ path, entries });
      }
    }
    level = next;
  }
  if (stoppedAfter) (options.log ?? (message => console.warn(message)))(`[project_skills] stopped looking for projects after ${stoppedAfter}; found ${found.length}`);

  const byPath = (dir: string) => relative(top, dir);
  const dirs = found.sort((a, b) => (byPath(a) < byPath(b) ? -1 : byPath(a) > byPath(b) ? 1 : 0));
  projectScanCache.set(top, { at: now(), dirs });
  return dirs;
}
