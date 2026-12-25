/** Types of project folders, free of Node imports so the renderer can use them. */

/** The AGENTS.md of a project's folder. */
export interface ProjectGuide {
  path: string;
  content: string;
  /** Longer than what is read; the rest is only in the file */
  truncated: boolean;
}

/** What making a project of a name in a location would do. */
export interface ProjectFolderPreview {
  /** The project's folder */
  path: string;
  exists: boolean;
  /** Put into a folder that is there without an AGENTS.md, folders ending in `/` */
  adds: string[];
  /** Why it cannot be made: no such location, no usable name, in the way or unreadable, already a project */
  problem?: 'location' | 'name' | 'unusable' | 'used';
}

/** What a project's page shows of its folder. */
export interface ProjectFolderInfo {
  guide: ProjectGuide | null;
  skills: Array<{ slug: string; name: string; description: string; path: string }>;
  /** In `assets/`, by name; what is in them is not listed */
  assetFolders?: Array<{ name: string; path: string }>;
  /** Something else in use that lies in the folder, which is why the app does not delete it */
  sharedWith?: string;
}

/** A project's own folder, as the system prompt gets it. */
export interface ProjectFolderPromptContext {
  path: string;
  missing: boolean;
  skillsPath: string;
  /** Names of the folders in `assets/` */
  assetFolders: string[];
}
