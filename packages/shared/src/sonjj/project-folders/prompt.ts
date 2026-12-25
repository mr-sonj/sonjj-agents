/** What the system prompt says of a project's own folder. */

import type { ProjectFolderPromptContext } from './types.ts';

/** Names listed of a project's assets: its own folder may hold thousands, and every chat carries the list. */
export const MAX_LISTED_ASSETS = 100;

/** The line for the assets past MAX_LISTED_ASSETS, if any. */
export function unlistedAssets(assets: readonly unknown[]): string[] {
  const more = assets.length - MAX_LISTED_ASSETS;
  return more > 0 ? [`(${more} more not listed: look in the folder)`] : [];
}

/** The project's own folder, and where skills and results go. Its AGENTS.md is listed with the context files. */
export function formatProjectFolder(folder: ProjectFolderPromptContext, sanitizeLine: (name: string) => string): string[] {
  const path = sanitizeLine(folder.path);
  if (folder.missing) {
    return [`The project's folder ${path} is not there (moved, or its drive is not mounted). Tell the user; do not create it.`, ''];
  }
  const lines: string[] = [];
  lines.push(`The project's folder is ${path}. Save results worth keeping there, where its AGENTS.md says, not in this session's own folder, which the user does not keep.`);
  lines.push(`Skills of this project are in ${sanitizeLine(folder.skillsPath)}/{slug}/SKILL.md; create skills specific to this project there.`);
  if (folder.assetFolders.length > 0) {
    lines.push('<project_asset_folders>', ...folder.assetFolders.slice(0, MAX_LISTED_ASSETS).map(name => `- ${sanitizeLine(name)}/`), ...unlistedAssets(folder.assetFolders), '</project_asset_folders>');
    lines.push('These folders are below <project_assets_path>. Their files are not listed here: look inside when one is relevant.');
  }
  lines.push('');
  return lines;
}
