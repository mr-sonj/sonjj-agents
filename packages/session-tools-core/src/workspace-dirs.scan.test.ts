import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MAX_FOLDER_ENTRIES,
  MAX_PROJECT_DEPTH,
  PROJECT_SCAN_TTL_MS,
  findProjectSkillDirs,
  invalidateProjectSkillDirs,
  isSkippedProjectFolder,
  readFolderEntries,
} from './workspace-dirs.ts';

// Finding the projects' skill folders below the working directory must stay cheap on any tree:
// a home folder, an Obsidian vault, a folder someone dropped node_modules or thousands of files into.
describe('project skills: a safe look for projects', () => {
  let root: string;
  let elsewhere: string;
  const logs: string[] = [];
  const skills = (rel: string) => join(root, rel, '.agents', 'skills');
  const project = (rel: string) => {
    mkdirSync(skills(rel), { recursive: true });
    return skills(rel);
  };
  const find = (options: Parameters<typeof findProjectSkillDirs>[1] = {}) => {
    invalidateProjectSkillDirs();
    return findProjectSkillDirs(root, { homeDir: elsewhere, log: line => logs.push(line), ...options });
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'project-skills-scan-'));
    elsewhere = mkdtempSync(join(tmpdir(), 'project-skills-home-'));
    logs.length = 0;
    invalidateProjectSkillDirs();
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(elsewhere, { recursive: true, force: true });
  });

  it('never looks into hidden, set aside, package, build or macOS package folders, any case, nor too deep', () => {
    for (const rel of ['App Notes', 'a/b/c/d', 'build-notes', 'distance', 'sonjj.com']) project(rel);
    const skipped = ['.obsidian/p', '.venv/p', '_archive/p', '__pycache__/p', 'node_modules/p', 'bower_components/p',
      'jspm_packages/p', 'vendor/p', 'Pods/p', 'Carthage/p', 'DerivedData/p', 'Build/p', 'dist/p', 'out/p', 'target/p',
      'coverage/p', 'venv/p', 'site-packages/p', 'Tool.app/p', 'Kit.framework/p', 'Res.bundle/p',
      'Photos Library.photoslibrary/p', 'Music.musiclibrary/p', 'TV.tvlibrary/p', 'App.xcodeproj/p', 'App.xcworkspace/p',
      'a/b/c/d/e'];
    for (const rel of skipped) project(rel);
    expect(MAX_PROJECT_DEPTH).toBe(4);
    expect(find()).toEqual(['App Notes', 'a/b/c/d', 'build-notes', 'distance', 'sonjj.com'].map(skills));
    expect(['sonjj.com', 'ptext.org', '@ledat', 'build-notes', 'App Notes', 'distance', 'Library'].filter(isSkippedProjectFolder)).toEqual([]);
    expect(logs).toEqual([]);
  });

  it('never looks into the Library of the home folder, only there', () => {
    const inHome = project('Library/p');
    const other = project('x/Library/p');
    expect(find({ homeDir: root })).toEqual([other]);
    expect(find()).toEqual([inHome, other]);
  });

  it.skipIf(process.platform === 'win32')('never follows a link to the root or a folder above it, and follows one elsewhere', () => {
    const inner = join(root, 'inner');
    mkdirSync(join(root, 'beside', '.agents', 'skills'), { recursive: true }); // reachable only through `inner/up`
    mkdirSync(join(elsewhere, 'linked', '.agents', 'skills'), { recursive: true });
    mkdirSync(join(inner, 'acme', '.agents', 'skills'), { recursive: true });
    symlinkSync(inner, join(inner, 'acme', 'self'));
    symlinkSync(root, join(inner, 'up'));
    symlinkSync('/', join(inner, 'disk'));
    symlinkSync(join(elsewhere, 'linked'), join(inner, 'linked'));
    invalidateProjectSkillDirs();
    expect(findProjectSkillDirs(inner, { homeDir: elsewhere, log: line => logs.push(line) })).toEqual([
      join(inner, 'acme', '.agents', 'skills'),
      join(inner, 'linked', '.agents', 'skills'),
    ]);
    expect(logs).toEqual([]);
  });

  it('reads at most the given number of entries of a folder', () => {
    mkdirSync(join(root, 'many'));
    for (let i = 0; i < 10; i++) writeFileSync(join(root, 'many', `f${i}.md`), '');
    expect(MAX_FOLDER_ENTRIES).toBe(2_000);
    expect(readFolderEntries(join(root, 'many'))).toHaveLength(10);
    expect(readFolderEntries(join(root, 'many'), 3)).toHaveLength(3);
    expect(readFolderEntries(join(root, 'missing'))).toEqual([]);
  });

  it('stops when its time is up, keeping what it found, and says so once', () => {
    for (const rel of ['a', 'b', 'c', 'd', 'e']) project(rel);
    let clock = 0;
    const found = find({ now: () => (clock += 100), budgetMs: 250 });
    expect(found.length).toBeGreaterThan(0);
    expect(found.length).toBeLessThan(5);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('stopped looking for projects after 250 ms');
  });

  it('keeps the projects found for PROJECT_SCAN_TTL_MS', () => {
    const acme = project('acme');
    expect(findProjectSkillDirs(root, { homeDir: elsewhere, now: () => 1_000 })).toEqual([acme]);
    const garden = project('garden');
    expect(findProjectSkillDirs(root, { homeDir: elsewhere, now: () => 1_000 + PROJECT_SCAN_TTL_MS - 1 })).toEqual([acme]);
    expect(findProjectSkillDirs(root, { homeDir: elsewhere, now: () => 1_000 + PROJECT_SCAN_TTL_MS })).toEqual([acme, garden]);
  });
});
