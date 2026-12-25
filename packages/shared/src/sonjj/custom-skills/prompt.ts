/** Where the workspace's skills and sources are, for the system prompt. */

import { getWorkspaceExtraSkillsPathGroups, getWorkspaceSkillsPath, getWorkspaceSourcesPath } from '../../workspaces/storage.ts';

/** `workspacePath`: what the prompt calls the workspace when there is no `workspaceRootPath`. */
export function skillPromptPaths(workspaceRootPath: string | undefined, workspacePath: string) {
  // The folders may be custom ones from the workspace config
  const sourcesPath = workspaceRootPath ? getWorkspaceSourcesPath(workspaceRootPath) : `${workspacePath}/sources`;
  const skillsPath = workspaceRootPath ? getWorkspaceSkillsPath(workspaceRootPath) : `${workspacePath}/skills`;
  // Extra skill folders (extraSkillDirs), one line each between workspace and global; the projects
  // found below the working directory (scanProjectSkills) in one line after global, not one per project
  const extraSkillDirs = workspaceRootPath ? getWorkspaceExtraSkillsPathGroups(workspaceRootPath) : null;
  const extraSkillLines = (extraSkillDirs?.listed ?? [])
    .map(dir => `- Extra: \`${dir}/{slug}/SKILL.md\`\n`)
    .join('');
  const foundSkillsLine = extraSkillDirs?.found.length && extraSkillDirs.projectsRoot
    ? `\n- Projects below \`${extraSkillDirs.projectsRoot}\` (${extraSkillDirs.found.length} with skills): \`{project}/.agents/skills/{slug}/SKILL.md\`, only names no level above has`
    : '';
  return { sourcesPath, skillsPath, extraSkillLines, foundSkillsLine };
}
