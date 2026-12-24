/**
 * The app's own data folder, `~/.sonjj-agents`, filled once from Craft Agents' `~/.craft-agent`.
 *
 * The old folder is copied, never changed: the official app and an older version of this one keep
 * working on it. The copy is made next to the target and renamed into place, so a crash or a second
 * instance never leaves half a folder behind. If it fails, this run stays on the old folder and the
 * next start tries again.
 *
 * Imports nothing else from the app: config/paths.ts settles the folder when it is first loaded, and this
 * has to run before that (see adopt.ts).
 */

import { chmodSync, cpSync, existsSync, lstatSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { basename, join, relative, sep } from 'path';
import { DATA_FOLDER } from './shown-path';

export { DATA_FOLDER };
export const CRAFT_DATA_FOLDER = '.craft-agent';

/** Tied to the running process or only of use to it. */
const LEFT_BEHIND = new Set(['.server.lock', 'logs']);

export type AdoptResult = 'custom' | 'present' | 'fresh' | 'copied' | 'failed';

/** Points paths into Craft's data folder (absolute, `~`, `$HOME`; also JSON-escaped `\\`) at the new one. */
export function repointPaths(text: string, home: string): string {
  const homes = [home, JSON.stringify(home).slice(1, -1)].map(h => h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`((?:~|\\$HOME|\\$\\{HOME\\}|${homes.join('|')})(?:/|\\\\{1,2}))\\.craft-agent(?![\\w-])`, 'g');
  return text.replace(pattern, (_match, prefix: string) => prefix + DATA_FOLDER);
}

/**
 * The first line of a session.jsonl. `sdkCwd` keeps the old path once the chat has started: Claude files
 * its transcript under that path, and a chat with another one could not be continued.
 */
export function repointSessionHeader(line: string, home: string): string {
  const old = JSON.parse(line) as Record<string, unknown>;
  const header = JSON.parse(repointPaths(line, home)) as Record<string, unknown>;
  if (old.sdkSessionId) {
    const sdkCwd = old.sdkCwd ?? old.workingDirectory;
    if (sdkCwd) header.sdkCwd = sdkCwd;
  }
  if (old.branchFromSdkCwd) header.branchFromSdkCwd = old.branchFromSdkCwd;
  return JSON.stringify(header);
}

function rewrite(file: string, change: (text: string) => string): void {
  const text = readFileSync(file, 'utf8');
  const changed = change(text);
  if (changed === text) return;
  const { atime, mtime } = statSync(file);
  writeFileSync(file, changed);
  utimesSync(file, atime, mtime);
}

function repointFolder(dir: string, home: string, inSession = false): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      // sessions/<id>/ holds the chat's own files, which stay as they were written
      if (!inSession && entry.name !== 'node_modules' && entry.name !== '.git') repointFolder(path, home, basename(dir) === 'sessions');
    } else if (!entry.isFile()) {
      continue;
    } else if (inSession) {
      if (entry.name !== 'session.jsonl') continue;
      rewrite(path, text => {
        const end = text.indexOf('\n');
        const line = end === -1 ? text : text.slice(0, end);
        try {
          return repointSessionHeader(line, home) + (end === -1 ? '' : text.slice(end));
        } catch {
          return text; // A header the app cannot read either
        }
      });
    } else if (/\.(json|md)$/.test(entry.name)) {
      rewrite(path, text => repointPaths(text, home));
    }
  }
}

export function adoptCraftData(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): AdoptResult {
  if (env.CRAFT_CONFIG_DIR?.trim()) return 'custom';
  const target = join(home, DATA_FOLDER);
  const source = join(home, CRAFT_DATA_FOLDER);
  if (existsSync(target)) return 'present';
  if (!existsSync(join(source, 'config.json'))) return 'fresh';

  const partial = `${target}.partial-${process.pid}`;
  try {
    const from = realpathSync(source);
    rmSync(partial, { recursive: true, force: true });
    cpSync(from, partial, {
      recursive: true,
      preserveTimestamps: true,
      verbatimSymlinks: true,
      filter: path => {
        if (LEFT_BEHIND.has(relative(from, path).split(sep)[0]!)) return false;
        const stat = lstatSync(path);
        return stat.isFile() || stat.isDirectory() || stat.isSymbolicLink();
      },
    });
    repointFolder(partial, home);
    chmodSync(partial, 0o700);
    renameSync(partial, target);
    console.log(`[data-folder] Copied ${source} to ${target}`);
    return 'copied';
  } catch (error) {
    rmSync(partial, { recursive: true, force: true });
    if (existsSync(target)) return 'present'; // Another instance was faster
    env.CRAFT_CONFIG_DIR = source;
    console.error(`[data-folder] Could not copy ${source}, using it as it is:`, error);
    return 'failed';
  }
}
