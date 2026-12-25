import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { appUsingFolder, useAppDataFolder } from './dev-data-folder.ts';

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'dev-data-folder-')); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

it('uses the data folder of the app unless another one is set', () => {
  const env: NodeJS.ProcessEnv = {};
  expect(useAppDataFolder(env, home)).toBe(join(home, '.sonjj-agents'));
  expect(env.CRAFT_CONFIG_DIR).toBe(join(home, '.sonjj-agents'));
  expect(useAppDataFolder({ CRAFT_CONFIG_DIR: '/other' }, home)).toBe('/other');
});

it('tells which app has the folder open, and not one that is gone', () => {
  mkdirSync(join(home, 'data'));
  const folder = join(home, 'data');
  expect(appUsingFolder(folder)).toBeNull();
  writeFileSync(join(folder, '.server.lock'), JSON.stringify({ pid: 42, startedAt: 1, execName: 'Sonjj Agents' }));
  expect(appUsingFolder(folder, () => '/Applications/Sonjj Agents.app/Contents/MacOS/Sonjj Agents')).toBe('Sonjj Agents (pid 42)');
  expect(appUsingFolder(folder, () => '/usr/sbin/cfprefsd')).toBeNull();
  expect(appUsingFolder(folder, () => '')).toBeNull();
});
