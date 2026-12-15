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

import { readdirSync, readFileSync, realpathSync, statSync, type Dirent } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';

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
/** How long the projects found stay current: their skill folders are looked up on every skill lookup. */
const PROJECT_SCAN_TTL_MS = 30_000;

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

/**
 * The workspace's extra skill folders: those listed in `extraSkillDirs`, in that order, then,
 * with `scanProjectSkills`, the `.agents/skills` folders of the projects below the working
 * directory (see `findProjectSkillDirs`). Each folder once even when reached through a symlink;
 * folders that do not exist are skipped, and so are the workspace skills folder and
 * ~/.agents/skills, which load as their own levels.
 */
export function resolveExtraSkillDirs(workspaceRootPath: string): string[] {
  const config = readWorkspaceDirs(workspaceRootPath);
  const dirs = [
    ...(config?.extraSkillDirs ?? []),
    ...(config?.projectsRoot ? findProjectSkillDirs(config.projectsRoot) : []),
  ];
  if (dirs.length === 0) return [];

  const seen = new Set(
    [resolveSkillsDir(workspaceRootPath), join(homedir(), '.agents', 'skills')].map(realDirectory),
  );
  return dirs.filter(dir => {
    const real = realDirectory(dir);
    if (real === null || seen.has(real)) return false;
    seen.add(real);
    return true;
  });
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

/** Folders never looked into for projects: hidden (`.git`, `.obsidian`), set aside (`_archive`), packages. */
export function isSkippedProjectFolder(name: string): boolean {
  return name.startsWith('.') || name.startsWith('_') || name === 'node_modules';
}

function readEntries(dir: string): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** The entry is a folder, or a link to one. */
function isFolderEntry(dir: string, entry: Dirent): boolean {
  return entry.isDirectory() || (entry.isSymbolicLink() && realDirectory(join(dir, entry.name)) !== null);
}

/**
 * The `.agents/skills` folders of the projects below `root`: folders holding a `.agents` folder
 * (the root's own does not count), at most `MAX_PROJECT_DEPTH` levels down, sorted by path below
 * the root. Folders starting with `.` or `_` and `node_modules` are never looked into; links to
 * folders are followed once. Stops after `MAX_SCANNED_FOLDERS` folders. Found again after
 * `PROJECT_SCAN_TTL_MS`.
 */
export function findProjectSkillDirs(root: string): string[] {
  const top = resolve(root);
  const cached = projectScanCache.get(top);
  if (cached && Date.now() - cached.at < PROJECT_SCAN_TTL_MS) return cached.dirs;

  const found: string[] = [];
  const seen = new Set([realDirectory(top) ?? top]);
  let level = [{ path: top, entries: readEntries(top) }];
  let scanned = 0;
  scan: for (let depth = 1; depth <= MAX_PROJECT_DEPTH && level.length > 0; depth++) {
    const next: typeof level = [];
    for (const parent of level) {
      for (const entry of parent.entries) {
        if (isSkippedProjectFolder(entry.name) || !isFolderEntry(parent.path, entry)) continue;
        const path = join(parent.path, entry.name);
        const real = realDirectory(path);
        if (!real || seen.has(real)) continue;
        if (scanned++ >= MAX_SCANNED_FOLDERS) break scan;
        seen.add(real);
        const entries = readEntries(path);
        const skills = join(path, '.agents', 'skills');
        if (entries.some(child => child.name === '.agents' && isFolderEntry(path, child)) && realDirectory(skills)) found.push(skills);
        next.push({ path, entries });
      }
    }
    level = next;
  }

  const byPath = (dir: string) => relative(top, dir);
  const dirs = found.sort((a, b) => (byPath(a) < byPath(b) ? -1 : byPath(a) > byPath(b) ? 1 : 0));
  projectScanCache.set(top, { at: Date.now(), dirs });
  return dirs;
}
