/**
 * The dev app runs on the installed app's data folder, as a packaged build does. CRAFT_CONFIG_DIR, from the
 * shell, .env or a numbered checkout, still wins.
 */

import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { adoptCraftData, DATA_FOLDER } from '../../packages/shared/src/sonjj/data-folder/index.ts';

export function useAppDataFolder(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  if (!env.CRAFT_CONFIG_DIR?.trim()) {
    adoptCraftData(env, home);
    // Set already when Craft's data could not be copied
    if (!env.CRAFT_CONFIG_DIR?.trim()) env.CRAFT_CONFIG_DIR = join(home, DATA_FOLDER);
  }
  return env.CRAFT_CONFIG_DIR!;
}

function commandOf(pid: number): string {
  try {
    return execFileSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/**
 * The app that has the folder open, or null. The app's own lock only stops a second copy of the same
 * program, and the dev app is `Electron` while the installed one is not.
 */
export function appUsingFolder(folder: string, command: (pid: number) => string = commandOf): string | null {
  try {
    const { pid, execName } = JSON.parse(readFileSync(join(folder, '.server.lock'), 'utf-8')) as { pid?: unknown; execName?: unknown };
    if (typeof pid !== 'number' || typeof execName !== 'string' || !execName) return null;
    // A pid can belong to another program by now
    return command(pid).split('/').at(-1) === execName ? `${execName} (pid ${pid})` : null;
  } catch {
    return null;
  }
}
