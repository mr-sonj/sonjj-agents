/**
 * Skills Storage
 *
 * CRUD operations for workspace skills.
 * Skills are stored in {workspace}/skills/{slug}/ directories.
 */

import {
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { parseFrontmatter } from '@craft-agent/session-tools-core/frontmatter';
import type { LoadedSkill, SkillMetadata, SkillSource } from './types.ts';
import { getWorkspaceExtraSkillsPathGroups, getWorkspaceSkillsPath } from '../workspaces/storage.ts';
import {
  validateIconValue,
  findIconFile,
  downloadIcon,
  needsIconDownload,
  isIconUrl,
} from '../utils/icon.ts';
import { isDirectorySafe, isDirectoryEntry, isFileSafe } from '../utils/files.ts';

// ============================================================
// Agent Skills Paths (Issue #171)
// ============================================================

/** Global agent skills directory: ~/.agents/skills/ */
export const GLOBAL_AGENT_SKILLS_DIR = join(homedir(), '.agents', 'skills');

/** Project-level agent skills relative directory name */
export const PROJECT_AGENT_SKILLS_DIR = '.agents/skills';

/**
 * Normalize requiredSources frontmatter to a clean string array.
 * Accepts a single string or array of strings, trims whitespace, and deduplicates.
 */
function normalizeRequiredSources(value: unknown): string[] | undefined {
  const asArray = typeof value === 'string'
    ? [value]
    : Array.isArray(value)
      ? value
      : undefined;

  if (!asArray) return undefined;

  const normalized = Array.from(new Set(
    asArray
      .filter((entry): entry is string => typeof entry === 'string')
      .map(entry => entry.trim())
      .filter(Boolean)
  ));

  return normalized.length > 0 ? normalized : undefined;
}

// ============================================================
// Parsing
// ============================================================

/**
 * Parse SKILL.md content and extract frontmatter + body
 */
function parseSkillFile(content: string): { metadata: SkillMetadata; body: string } | null {
  try {
    const parsed = parseFrontmatter(content);

    // Validate required fields
    if (!parsed.data.name || !parsed.data.description) {
      return null;
    }

    // Validate and extract optional icon field
    // Only accepts emoji or URL - rejects inline SVG and relative paths
    const icon = validateIconValue(parsed.data.icon, 'Skills');

    return {
      metadata: {
        name: parsed.data.name as string,
        description: parsed.data.description as string,
        globs: parsed.data.globs as string[] | undefined,
        alwaysAllow: parsed.data.alwaysAllow as string[] | undefined,
        icon,
        requiredSources: normalizeRequiredSources(parsed.data.requiredSources),
      },
      body: parsed.content,
    };
  } catch {
    return null;
  }
}

// ============================================================
// Load Operations
// ============================================================

/**
 * Load a single skill from a directory
 * @param skillsDir - Absolute path to skills directory
 * @param slug - Skill directory name
 * @param source - Where this skill is loaded from
 */
function loadSkillFromDir(skillsDir: string, slug: string, source: SkillSource): LoadedSkill | null {
  const skillDir = join(skillsDir, slug);
  const skillFile = join(skillDir, 'SKILL.md');

  // Check directory exists
  if (!isDirectorySafe(skillDir)) {
    return null;
  }

  // Check SKILL.md is a file: a link to a pipe or a device (/dev/zero) would block or never end
  if (!isFileSafe(skillFile)) {
    return null;
  }

  // Read and parse SKILL.md
  let content: string;
  try {
    content = readFileSync(skillFile, 'utf-8');
  } catch {
    return null;
  }

  const parsed = parseSkillFile(content);
  if (!parsed) {
    return null;
  }

  return {
    slug,
    metadata: parsed.metadata,
    content: parsed.body,
    iconPath: findIconFile(skillDir),
    path: skillDir,
    source,
  };
}

/**
 * Load all skills from a directory
 * @param skillsDir - Absolute path to skills directory
 * @param source - Where these skills are loaded from
 * @param skipSlugs - Slugs already loaded elsewhere; their folders are not read
 */
function loadSkillsFromDir(skillsDir: string, source: SkillSource, skipSlugs?: ReadonlySet<string>): LoadedSkill[] {
  if (!existsSync(skillsDir)) {
    return [];
  }

  const skills: LoadedSkill[] = [];

  try {
    const entries = readdirSync(skillsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (skipSlugs?.has(entry.name) || !isDirectoryEntry(skillsDir, entry)) continue;

      const skill = loadSkillFromDir(skillsDir, entry.name, source);
      if (skill) {
        skills.push(skill);
      }
    }
  } catch {
    // Ignore errors reading skills directory
  }

  return skills;
}

/**
 * Load a single skill from a workspace
 * @param workspaceRoot - Absolute path to workspace root
 * @param slug - Skill directory name
 */
export function loadSkill(workspaceRoot: string, slug: string): LoadedSkill | null {
  const skillsDir = getWorkspaceSkillsPath(workspaceRoot);
  return loadSkillFromDir(skillsDir, slug, 'workspace');
}

/**
 * Load all skills from a workspace
 * @param workspaceRoot - Absolute path to workspace root
 */
export function loadWorkspaceSkills(workspaceRoot: string): LoadedSkill[] {
  const skillsDir = getWorkspaceSkillsPath(workspaceRoot);
  return loadSkillsFromDir(skillsDir, 'workspace');
}

/** The skills in a folder's own `.agents/skills`, and no other level. */
export function loadSkillsOfFolder(folder: string): LoadedSkill[] {
  return loadSkillsFromDir(join(folder, PROJECT_AGENT_SKILLS_DIR), 'project');
}

// ── Skills cache ────────────────────────────────────────────────────────
// loadAllSkills reads from 3 directories plus any extra ones on every call (~100ms).
// The result rarely changes during a session, so we cache it per
// (workspaceRoot, projectRoot) pair with a 5-minute safety TTL.

const skillsCache = new Map<string, { skills: LoadedSkill[]; ts: number; stamp: string }>();
const SKILLS_CACHE_TTL = 5 * 60_000; // 5 minutes

/** Changes when a skill is added to, removed from or edited in the folders' `.agents/skills`, which no watcher covers. */
function folderSkillsStamp(folders: ReadonlyArray<string | undefined>): string {
  return [...new Set(folders)].flatMap(folder => {
    if (!folder) return [];
    const dir = join(folder, PROJECT_AGENT_SKILLS_DIR);
    try {
      return readdirSync(dir).map(name => {
        const path = join(dir, name);
        // Bun throws for a path below a plain file (.DS_Store), which must not hide the other entries
        if (!isDirectorySafe(path)) return path;
        const stats = statSync(join(path, 'SKILL.md'), { throwIfNoEntry: false });
        return `${path}:${stats?.mtimeMs}:${stats?.size}`;
      });
    } catch {
      return [];
    }
  }).join('\n');
}

/** Invalidate the skills cache (call on working dir change or skill file events). */
export function invalidateSkillsCache(): void {
  skillsCache.clear();
}

/**
 * Load all skills from all sources (global, extra, workspace, project)
 * Skills with the same slug are overridden by higher-priority sources.
 * Priority: projects found (lowest) < global < extra < workspace < project (highest).
 * Among the extra folders (`extraSkillDirs`), the first one listed wins. The skills of the projects
 * found below the working directory (`scanProjectSkills`) only add names no other level has, so a
 * project, a cloned one too, never replaces the user's own skill; the first project by path wins.
 *
 * Results are cached per (workspaceRoot, projectRoot) pair. Call
 * invalidateSkillsCache() on working directory changes or skill file events.
 *
 * @param workspaceRoot - Absolute path to workspace root
 * @param projectRoot - Optional project root (working directory) for project-level skills
 * @param projectFolder - Folder of the project the session belongs to; its skills rank right below projectRoot's
 */
export function loadAllSkills(workspaceRoot: string, projectRoot?: string, projectFolder?: string): LoadedSkill[] {
  const cacheKey = `${workspaceRoot}::${projectRoot ?? ''}::${projectFolder ?? ''}`;
  const now = Date.now();
  const stamp = folderSkillsStamp([projectFolder, projectRoot]);
  const cached = skillsCache.get(cacheKey);
  if (cached && cached.stamp === stamp && now - cached.ts < SKILLS_CACHE_TTL) {
    return cached.skills;
  }

  const skillsBySlug = new Map<string, LoadedSkill>();

  // 1. Global skills (lowest priority): ~/.agents/skills/
  for (const skill of loadSkillsFromDir(GLOBAL_AGENT_SKILLS_DIR, 'global')) {
    skillsBySlug.set(skill.slug, skill);
  }

  // 2. Extra skill folders: the first folder listed wins a slug, so later copies are not read
  const { listed, found } = getWorkspaceExtraSkillsPathGroups(workspaceRoot);
  const extraSlugs = new Set<string>();
  for (const dir of listed) {
    for (const skill of loadSkillsFromDir(dir, 'extra', extraSlugs)) {
      extraSlugs.add(skill.slug);
      skillsBySlug.set(skill.slug, skill);
    }
  }

  // Projects found below the working directory: only names no level above holds, the first project winning
  const taken = new Set(skillsBySlug.keys());
  for (const dir of found) {
    for (const skill of loadSkillsFromDir(dir, 'extra', taken)) {
      taken.add(skill.slug);
      skillsBySlug.set(skill.slug, skill);
    }
  }

  // 3. Workspace skills
  for (const skill of loadWorkspaceSkills(workspaceRoot)) {
    skillsBySlug.set(skill.slug, skill);
  }

  // 4. Project skills (highest priority): the session's project, then {projectRoot}/.agents/skills/
  for (const folder of [projectFolder, projectRoot]) {
    if (!folder) continue;
    const projectSkillsDir = join(folder, PROJECT_AGENT_SKILLS_DIR);
    for (const skill of loadSkillsFromDir(projectSkillsDir, 'project')) {
      skillsBySlug.set(skill.slug, skill);
    }
  }

  const result = Array.from(skillsBySlug.values());
  skillsCache.set(cacheKey, { skills: result, ts: now, stamp });
  return result;
}

/**
 * Load a single skill by slug from all sources (project > workspace > extra > global > projects found).
 * Unlike loadAllSkills(), this only reads the specific slug directory — O(1) not O(N).
 *
 * @param workspaceRoot - Absolute path to workspace root
 * @param slug - Skill slug to load
 * @param projectRoot - Optional project root for project-level skills
 * @param projectFolder - Folder of the project the session belongs to, right below projectRoot
 */
export function loadSkillBySlug(workspaceRoot: string, slug: string, projectRoot?: string, projectFolder?: string): LoadedSkill | null {
  // Highest priority: project-level
  for (const folder of [projectRoot, projectFolder]) {
    if (!folder) continue;
    const projectSkillsDir = join(folder, PROJECT_AGENT_SKILLS_DIR);
    const skill = loadSkillFromDir(projectSkillsDir, slug, 'project');
    if (skill) return skill;
  }

  // Then workspace
  const workspaceSkill = loadSkillFromDir(getWorkspaceSkillsPath(workspaceRoot), slug, 'workspace');
  if (workspaceSkill) return workspaceSkill;

  // Then the extra folders, in the order listed
  const { listed, found } = getWorkspaceExtraSkillsPathGroups(workspaceRoot);
  for (const dir of listed) {
    const extraSkill = loadSkillFromDir(dir, slug, 'extra');
    if (extraSkill) return extraSkill;
  }

  // Then global
  const globalSkill = loadSkillFromDir(GLOBAL_AGENT_SKILLS_DIR, slug, 'global');
  if (globalSkill) return globalSkill;

  // Lowest priority: the projects found below the working directory, by path
  for (const dir of found) {
    const projectSkill = loadSkillFromDir(dir, slug, 'extra');
    if (projectSkill) return projectSkill;
  }
  return null;
}

/**
 * Get icon path for a skill
 * @param workspaceRoot - Absolute path to workspace root
 * @param slug - Skill directory name
 */
export function getSkillIconPath(workspaceRoot: string, slug: string): string | null {
  const skillsDir = getWorkspaceSkillsPath(workspaceRoot);
  const skillDir = join(skillsDir, slug);

  if (!existsSync(skillDir)) {
    return null;
  }

  return findIconFile(skillDir) || null;
}

// ============================================================
// Delete Operations
// ============================================================

/**
 * Delete a skill from a workspace
 * @param workspaceRoot - Absolute path to workspace root
 * @param slug - Skill directory name
 */
export function deleteSkill(workspaceRoot: string, slug: string): boolean {
  const skillsDir = getWorkspaceSkillsPath(workspaceRoot);
  const skillDir = join(skillsDir, slug);

  if (!existsSync(skillDir)) {
    return false;
  }

  try {
    rmSync(skillDir, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

// ============================================================
// Utility Functions
// ============================================================

/**
 * Check if a skill exists in a workspace
 * @param workspaceRoot - Absolute path to workspace root
 * @param slug - Skill directory name
 */
export function skillExists(workspaceRoot: string, slug: string): boolean {
  const skillsDir = getWorkspaceSkillsPath(workspaceRoot);
  const skillDir = join(skillsDir, slug);
  const skillFile = join(skillDir, 'SKILL.md');

  return existsSync(skillDir) && existsSync(skillFile);
}

/**
 * List skill slugs in a workspace
 * @param workspaceRoot - Absolute path to workspace root
 */
export function listSkillSlugs(workspaceRoot: string): string[] {
  const skillsDir = getWorkspaceSkillsPath(workspaceRoot);

  if (!existsSync(skillsDir)) {
    return [];
  }

  try {
    return readdirSync(skillsDir, { withFileTypes: true })
      .filter((entry) => {
        if (!isDirectoryEntry(skillsDir, entry)) return false;
        const skillFile = join(skillsDir, entry.name, 'SKILL.md');
        return existsSync(skillFile);
      })
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

// ============================================================
// Icon Download (uses shared utilities)
// ============================================================

/**
 * Download an icon from a URL and save it to the skill directory.
 * Returns the path to the downloaded icon, or null on failure.
 */
export async function downloadSkillIcon(
  skillDir: string,
  iconUrl: string
): Promise<string | null> {
  return downloadIcon(skillDir, iconUrl, 'Skills');
}

/**
 * Check if a skill needs its icon downloaded.
 * Returns true if metadata has a URL icon and no local icon file exists.
 */
export function skillNeedsIconDownload(skill: LoadedSkill): boolean {
  return needsIconDownload(skill.metadata.icon, skill.iconPath);
}

// Re-export icon utilities for convenience
export { isIconUrl } from '../utils/icon.ts';
