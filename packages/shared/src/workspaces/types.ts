/**
 * Workspace Types
 *
 * Workspaces are the top-level organizational unit. Everything (sources, sessions)
 * is scoped to a workspace.
 *
 * Directory structure:
 * ~/.craft-agent/workspaces/{slug}/
 *   ├── config.json      - Workspace settings
 *   ├── sources/         - Data sources (MCP, API, local)
 *   └── sessions/        - Conversation sessions
 */

import type { PermissionMode } from '../agent/mode-manager.ts';
import type { ThinkingLevel } from '../agent/thinking-levels.ts';

/**
 * A user-defined prompt chip shown on the new-chat screen.
 * Stored in workspace config.json under `chatStarters`.
 */
export interface ChatStarter {
  label: string;
  prompt: string;
}

/**
 * Local MCP server configuration
 * Controls whether stdio-based (local subprocess) MCP servers can be spawned.
 */
export interface LocalMcpConfig {
  /**
   * Whether local (stdio) MCP servers are enabled for this workspace.
   * When false, only HTTP-based MCP servers will be used.
   * Default: true (can be overridden by CRAFT_LOCAL_MCP_ENABLED env var)
   */
  enabled: boolean;
}

/**
 * Workspace configuration (stored in config.json)
 */
export interface WorkspaceConfig {
  id: string;
  name: string;
  slug: string; // Folder name (URL-safe)

  /**
   * Default settings for new sessions in this workspace
   */
  defaults?: {
    model?: string;
    /** Default LLM connection for new sessions (slug). Overrides global default. */
    defaultLlmConnection?: string;
    enabledSourceSlugs?: string[]; // Sources to enable by default
    permissionMode?: PermissionMode; // Default permission mode ('safe', 'ask', 'guarded', 'allow-all')
    cyclablePermissionModes?: PermissionMode[]; // Which modes can be cycled with SHIFT+TAB (min 2, default: Explore, Ask, Execute)
    workingDirectory?: string;
    /** Folder last picked in a session, remembered so the next new session starts there.
     *  Cleared on reset, which sends new sessions back to {@link workingDirectory}. */
    lastSessionWorkingDirectory?: string;
    thinkingLevel?: ThinkingLevel; // Default thinking level for new sessions (default: 'medium')
    codingMode?: boolean; // Start new sessions in coding mode (default: off)
    /** Custom directory path for skills. Undefined = uses {workspaceRoot}/skills/ */
    skillsDirectory?: string;
    /** Custom directory path for sources. Undefined = uses {workspaceRoot}/sources/ */
    sourcesDirectory?: string;
    /** More folders to load skills from. Relative = from {workspaceRoot} */
    extraSkillDirs?: string[];
    /**
     * Also load the skills of every project below `workingDirectory`: the `.agents/skills` folder
     * of each folder there holding `.agents/` (not the working directory's own). Only `true` is on.
     */
    scanProjectSkills?: boolean;
    colorTheme?: string; // Color theme override for this workspace (preset ID). Undefined = inherit from app default.
  };

  /**
   * Local MCP server configuration.
   * Controls whether stdio-based MCP servers can be spawned in this workspace.
   * Resolution order: ENV (CRAFT_LOCAL_MCP_ENABLED) > workspace config > default (true)
   */
  localMcpServers?: LocalMcpConfig;

  /**
   * Custom prompt chips shown on the new-chat screen for this workspace.
   * When non-empty, replaces the auto-generated source-based suggestions.
   * Capped at 3 chips.
   */
  chatStarters?: ChatStarter[];

  /**
   * Auto working directory: a new session's first message may move the session to the project
   * folder it is about (only `true` is on): a folder below `defaults.workingDirectory` holding
   * `.agents/`, whose AGENTS.md frontmatter has a `description`. Guide for agents:
   * `docs/auto-working-directory.md`.
   */
  autoWorkingDirectory?: boolean;

  /**
   * With `autoWorkingDirectory` and the decision model on: a new chat's message is sent to that model
   * while it is written, to show where the chat would go. On unless `false`.
   */
  autoWorkingDirectorySuggest?: boolean;

  createdAt: number;
  updatedAt: number;
}

/**
 * Workspace creation input
 */
export interface CreateWorkspaceInput {
  name: string;
  defaults?: WorkspaceConfig['defaults'];
}

/**
 * Loaded workspace with resolved sources
 */
export interface LoadedWorkspace {
  config: WorkspaceConfig;
  sourceSlugs: string[]; // Available source slugs (not fully loaded to save memory)
  sessionCount: number; // Number of sessions
}

/**
 * Workspace summary for listing (lightweight)
 */
export interface WorkspaceSummary {
  slug: string;
  name: string;
  sourceCount: number;
  sessionCount: number;
  createdAt: number;
  updatedAt: number;
}
