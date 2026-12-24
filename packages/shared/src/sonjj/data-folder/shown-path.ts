/**
 * Prompts and guides name the data folder as `~/.sonjj-agents`. With CRAFT_CONFIG_DIR set the data is
 * elsewhere, so a path written that way is looked up there. No imports: utils/paths.ts uses it.
 */
export const DATA_FOLDER = '.sonjj-agents';

export function resolveShownPath(path: string, env: NodeJS.ProcessEnv = process.env): string {
  const custom = env.CRAFT_CONFIG_DIR?.trim();
  const shown = `~/${DATA_FOLDER}`;
  if (!custom || (path !== shown && !path.startsWith(`${shown}/`))) return path;
  return custom.replace(/[\\/]+$/, '') + path.slice(shown.length);
}
