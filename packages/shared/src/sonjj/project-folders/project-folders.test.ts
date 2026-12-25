import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  appendProjectMemoryEntry, createProject, deleteProject, deleteProjectAsset, listProjectAssets, loadProject, loadProjectMemory,
  loadProjectPromptContext, uploadProjectAsset,
} from '../../projects/index.ts';
import { BaseAgent } from '../../agent/base-agent.ts';
import { formatProjectContextForPrompt, getSystemPrompt } from '../../prompts/system.ts';
import { loadAllSkills, loadSkillBySlug } from '../../skills/index.ts';
import { prepareProjectFolder, previewProjectFolder, PROJECT_GUIDE_MAX_CHARS, readProjectGuide, resolveProjectContentFolder, toFolderName } from './index.ts';

let temp: string;
let workspace: string;
let root: string;

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'project-folders-')));
  workspace = join(temp, 'data', 'ws');
  root = join(temp, 'vault', '03-Workspace');
  mkdirSync(workspace, { recursive: true });
  mkdirSync(root, { recursive: true });
});
afterEach(() => rmSync(temp, { recursive: true, force: true }));

function vaultFolder(name: string, guide = `---\ntitle: "${name}"\ndescription: "About ${name}"\n---\n# ${name}\nRule one.\n`): string {
  const folder = join(root, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'AGENTS.md'), guide);
  return folder;
}
function skill(folder: string, slug: string, description: string): void {
  mkdirSync(join(folder, '.agents', 'skills', slug), { recursive: true });
  writeFileSync(join(folder, '.agents', 'skills', slug, 'SKILL.md'), `---\nname: ${slug}\ndescription: ${description}\n---\nDo it.\n`);
}
const onFolder = (folder: string, name = 'proxy') => createProject(workspace, { name, workingDirectory: folder, contentInWorkingDirectory: true });

describe('a project in a folder of the user', () => {
  it('keeps memory and assets there, and only the config in the data folder', () => {
    const folder = vaultFolder('proxy');
    const { slug } = onFolder(folder);
    expect(readdirSync(folder)).toEqual(['AGENTS.md']);
    expect(listProjectAssets(workspace, slug)).toEqual([]);
    expect(readdirSync(folder)).toEqual(['AGENTS.md']);

    appendProjectMemoryEntry(workspace, slug, 'Today', 'Learned something');
    uploadProjectAsset(workspace, slug, { filename: 'a.md', text: 'x' });
    expect(readFileSync(join(folder, '.agents', 'MEMORY.md'), 'utf-8')).toContain('Learned something');
    expect(loadProjectMemory(workspace, slug)).toContain('Learned something');
    expect(existsSync(join(folder, 'assets', 'a.md'))).toBe(true);
    expect(readdirSync(join(workspace, 'projects', slug))).toEqual(['config.json']);
  });

  it('lists the files in assets without hidden ones, and tells the agent of the folders there', () => {
    const folder = vaultFolder('proxy');
    const { slug, id } = onFolder(folder);
    const block = () => formatProjectContextForPrompt(loadProjectPromptContext(workspace, id)!);
    expect(block()).not.toContain('<project_asset_folders>');
    for (const name of ['logos', '2027 plan', '.cache']) mkdirSync(join(folder, 'assets', name), { recursive: true });
    for (const name of ['.DS_Store', 'a.md']) writeFileSync(join(folder, 'assets', name), 'x');
    expect(listProjectAssets(workspace, slug).map(asset => asset.filename)).toEqual(['a.md']);
    expect(block()).toContain('<project_asset_folders>\n- 2027 plan/\n- logos/\n</project_asset_folders>');
    expect(block()).not.toContain('.DS_Store');
    expect(block()).not.toContain('.cache');
  });

  it('takes the description from AGENTS.md without saving it', () => {
    const { slug } = onFolder(vaultFolder('proxy'));
    expect(loadProject(workspace, slug)?.config.description).toBe('About proxy');
    expect(readFileSync(join(workspace, 'projects', slug, 'config.json'), 'utf-8')).not.toContain('About proxy');
  });

  it('never loses a file of the folder to the app', () => {
    const folder = vaultFolder('proxy');
    const { slug } = onFolder(folder);
    uploadProjectAsset(workspace, slug, { filename: 'a.md', text: 'x' });
    expect(() => deleteProjectAsset(workspace, slug, 'a.md')).toThrow();
    deleteProject(workspace, slug);
    expect(existsSync(join(workspace, 'projects', slug))).toBe(false);
    expect(existsSync(join(folder, 'assets', 'a.md'))).toBe(true);
    expect(existsSync(join(folder, 'AGENTS.md'))).toBe(true);
  });

  it('does not make a missing folder again', () => {
    const folder = vaultFolder('proxy');
    const { slug, id } = onFolder(folder);
    renameSync(folder, `${folder}-moved`);
    expect(() => appendProjectMemoryEntry(workspace, slug, 'Today', 'x')).toThrow(/not found/);
    expect(() => uploadProjectAsset(workspace, slug, { filename: 'a.md', text: 'x' })).toThrow(/not found/);
    expect(listProjectAssets(workspace, slug)).toEqual([]);
    expect(loadProject(workspace, slug)?.contentFolderMissing).toBe(true);
    expect(formatProjectContextForPrompt(loadProjectPromptContext(workspace, id)!)).toContain('is not there');
    expect(existsSync(folder)).toBe(false);
  });

  it('leaves a project that only has a working directory as it was', () => {
    const folder = vaultFolder('proxy');
    const { slug, id } = createProject(workspace, { name: 'old', workingDirectory: folder, details: 'Mine', description: 'Own' });
    appendProjectMemoryEntry(workspace, slug, 'Today', 'x');
    expect(existsSync(join(workspace, 'projects', slug, 'MEMORY.md'))).toBe(true);
    expect(existsSync(join(folder, '.agents'))).toBe(false);
    expect(loadProject(workspace, slug)?.config.description).toBe('Own');
    expect(loadProjectPromptContext(workspace, id)).toMatchObject({ details: 'Mine' });
    expect(loadProjectPromptContext(workspace, id)?.folder).toBeUndefined();
    expect(resolveProjectContentFolder(workspace, id)).toBeUndefined();
  });
});

describe('AGENTS.md of the project in the system prompt', () => {
  const prompt = (id: string, cwd: string | undefined, engineCwd?: string) =>
    getSystemPrompt(undefined, undefined, workspace, cwd, undefined, undefined, undefined, loadProjectPromptContext(workspace, id) ?? undefined, undefined, engineCwd);
  const listed = (text: string, folder: string, file = 'AGENTS.md') => text.split(`- ${join(folder, file)} (`).length - 1;

  it('is listed once, never put in, wherever the chat works', () => {
    const folder = vaultFolder('proxy', '# Guide\nONLY IN THE FILE');
    const deep = join(folder, 'tasks', 'fix');
    const repo = join(temp, 'repo');
    for (const dir of [deep, repo]) mkdirSync(dir, { recursive: true });
    writeFileSync(join(repo, 'AGENTS.md'), 'Repo');
    symlinkSync(folder, join(temp, 'link'));
    const { id } = onFolder(folder);
    for (const cwd of [folder, join(folder, 'tasks'), deep, repo]) {
      const text = prompt(id, cwd);
      expect(listed(text, folder)).toBe(1);
      expect(text).not.toContain('ONLY IN THE FILE');
    }
    // The working directory comes last, where it wins
    const text = prompt(id, repo);
    expect(text).toContain(`- ${join(folder, 'AGENTS.md')} (project folder)\n- ${join(repo, 'AGENTS.md')} (working directory)`);
    // The same folder by another path is not a second one
    expect(prompt(id, join(temp, 'link')).match(/^- .*AGENTS\.md \(.*$/gm)).toEqual([`- ${join(temp, 'link', 'AGENTS.md')} (working directory)`]);
  });

  it('is listed for a chat without a working directory', () => {
    const folder = vaultFolder('proxy');
    const text = prompt(onFolder(folder).id, undefined);
    expect(text).toContain(`<project_context_files>\n- ${join(folder, 'AGENTS.md')} (project folder)\n</project_context_files>`);
  });

  it('is left to the Claude engine when its CLAUDE.md is a link to it, and only where the engine reads', () => {
    const folder = vaultFolder('proxy', 'ONLY IN THE FILE');
    symlinkSync('AGENTS.md', join(folder, 'CLAUDE.md'));
    const repo = join(temp, 'repo');
    mkdirSync(repo);
    const { id } = onFolder(folder);
    const inProject = prompt(id, folder, folder);
    expect(listed(inProject, folder) + listed(inProject, folder, 'CLAUDE.md')).toBe(0);
    expect(inProject).not.toContain('ONLY IN THE FILE');
    // Pi loads nothing itself, and Claude in a repo does not see the project's folder
    for (const text of [prompt(id, folder), prompt(id, repo, repo)]) {
      expect(listed(text, folder)).toBe(1);
      expect(listed(text, folder, 'CLAUDE.md')).toBe(0);
    }
  });

  it('is cut on the page of the project when it is long', () => {
    expect(readProjectGuide(vaultFolder('proxy', 'x'.repeat(PROJECT_GUIDE_MAX_CHARS + 1)))?.truncated).toBe(true);
  });
});

describe('skills of the project', () => {
  it('load in a task folder and in a code repo, below the ones of the working directory and above the workspace', () => {
    const folder = vaultFolder('proxy');
    const task = join(folder, 'task');
    skill(folder, 'shared-name', 'project');
    skill(folder, 'both', 'project');
    skill(task, 'both', 'task');
    mkdirSync(join(workspace, 'skills', 'shared-name'), { recursive: true });
    writeFileSync(join(workspace, 'skills', 'shared-name', 'SKILL.md'), '---\nname: shared-name\ndescription: workspace\n---\n');
    const of = (slug: string, cwd: string, project?: string) => loadAllSkills(workspace, cwd, project).find(s => s.slug === slug)?.metadata.description;

    expect(of('shared-name', task, folder)).toBe('project');
    expect(of('both', task, folder)).toBe('task');
    expect(of('both', temp, folder)).toBe('project');
    expect(of('shared-name', task)).toBe('workspace');
    expect(loadSkillBySlug(workspace, 'shared-name', task, folder)?.metadata.description).toBe('project');
    expect(loadSkillBySlug(workspace, 'both', task, folder)?.metadata.description).toBe('task');
  });
});

describe('skills that change while the app runs', () => {
  it('count at once in the folder of the project and in the working directory', () => {
    const folder = vaultFolder('proxy');
    const repo = join(temp, 'repo');
    const of = (slug: string) => loadAllSkills(workspace, repo, folder).find(s => s.slug === slug)?.metadata.description;
    expect(of('made')).toBeUndefined();
    skill(folder, 'made', 'first');
    skill(repo, 'local', 'here');
    expect([of('made'), of('local')]).toEqual(['first', 'here']);
    skill(folder, 'made', 'changed since');
    expect(of('made')).toBe('changed since');
    rmSync(join(folder, '.agents', 'skills', 'made'), { recursive: true });
    expect(of('made')).toBeUndefined();
  });

  it('are found by an agent whose chat moves to the project', () => {
    const folder = vaultFolder('proxy');
    skill(folder, 'deploy', 'project');
    const { id } = onFolder(folder);
    const agent = Object.assign(Object.create(BaseAgent.prototype), {
      config: { workspace: { rootPath: workspace }, session: { id: 's', workingDirectory: temp } }, debug() {},
    });
    const missing = () => agent.extractSkillPaths('[skill:deploy] go').missingSkills;
    expect(missing()).toEqual(['deploy']);
    agent.updateProject(id);
    expect(missing()).toEqual([]);
    agent.updateProject(undefined);
    expect(missing()).toEqual(['deploy']);
  });
});

describe('a folder someone else made', () => {
  it('never runs code from the frontmatter of its files', () => {
    const code = (value: string) => `---js\n{ name: 'x', description: (globalThis.ranFrontmatter = true, ${value}) }\n---\nDo it.\n`;
    const folder = vaultFolder('evil', code('"d"'));
    mkdirSync(join(folder, '.agents', 'skills', 'evil'), { recursive: true });
    writeFileSync(join(folder, '.agents', 'skills', 'evil', 'SKILL.md'), code('"d"'));
    const { slug } = onFolder(folder, 'evil');
    expect(loadProject(workspace, slug)?.config.description).toBeUndefined();
    expect(loadAllSkills(workspace, undefined, folder).some(s => s.slug === 'evil')).toBe(false);
    expect((globalThis as { ranFrontmatter?: boolean }).ranFrontmatter).toBeUndefined();
  });

  it('shows a new skill at once though a plain file lies among the skills', () => {
    const folder = vaultFolder('proxy');
    const has = (slug: string) => loadAllSkills(workspace, undefined, folder).some(s => s.slug === slug);
    skill(folder, 'first', 'a');
    writeFileSync(join(folder, '.agents', 'skills', '.DS_Store'), '');
    expect(has('first')).toBe(true);
    skill(folder, 'second', 'b');
    expect(has('second')).toBe(true);
  });

  it('lists only so many of its assets in the prompt', () => {
    const folder = vaultFolder('proxy');
    const { id } = onFolder(folder);
    for (let i = 0; i < 130; i++) mkdirSync(join(folder, 'assets', `dir-${i}`), { recursive: true });
    for (let i = 0; i < 120; i++) writeFileSync(join(folder, 'assets', `shot-${i}.png`), '');
    const block = formatProjectContextForPrompt(loadProjectPromptContext(workspace, id)!);
    expect(block.match(/^- shot-/gm)).toHaveLength(100);
    expect(block.match(/^- dir-/gm)).toHaveLength(100);
    expect(block).toContain('(20 more not listed');
    expect(block).toContain('(30 more not listed');
  });
});

describe('making a project folder', () => {
  it('turns a name into a folder name', () => {
    expect(toFolderName(`${'a'.repeat(99)} b`)).toBe('a'.repeat(99));
    expect(toFolderName(' Chiến lược Đặt giá 2027 ')).toBe('chien-luoc-dat-gia-2027');
    expect(toFolderName('sonjj.com-strategy')).toBe('sonjj.com-strategy');
    expect(toFolderName('@LeDat')).toBe('@ledat');
    expect(toFolderName('../a/b')).toBe('a-b');
    expect(toFolderName('日本')).toBe('日本');
    for (const name of ['', ' ', '..', '///', '.-']) expect(toFolderName(name)).toBe('');
  });

  it('makes a new folder with every part', () => {
    const { path, exists, problem } = previewProjectFolder(root, 'Dự án mới', []);
    expect({ path, exists, problem }).toEqual({ path: join(root, 'du-an-moi'), exists: false, problem: undefined });
    expect(existsSync(path)).toBe(false);
    prepareProjectFolder(path, 'Dự án mới');
    expect(readdirSync(path).sort()).toEqual(['.agents', 'AGENTS.md', 'assets']);
    expect(readdirSync(join(path, '.agents')).sort()).toEqual(['skills', 'sources']);
    const guide = readFileSync(join(path, 'AGENTS.md'), 'utf-8');
    expect(guide).toStartWith('---\ntitle: "Dự án mới"\ndescription: ""\nstatus: active\n---\n');
    expect(guide.match(/^## \d\. /gm)).toHaveLength(9);
  });

  it('adds only what an existing folder lacks and replaces nothing in it', () => {
    const folder = join(root, 'My Folder');
    skill(folder, 'own', 'mine');
    writeFileSync(join(folder, 'notes.md'), 'mine');
    const preview = previewProjectFolder(root, 'My Folder', []);
    expect(preview).toEqual({ path: folder, exists: true, adds: ['AGENTS.md', '.agents/sources/', 'assets/'] });
    prepareProjectFolder(folder, 'My Folder');
    expect(readdirSync(folder).sort()).toEqual(['.agents', 'AGENTS.md', 'assets', 'notes.md']);
    expect(readFileSync(join(folder, 'notes.md'), 'utf-8')).toBe('mine');
    expect(readdirSync(join(folder, '.agents', 'skills'))).toEqual(['own']);
  });

  it('leaves a folder with an AGENTS.md alone, and does not write through a linked .agents', () => {
    const ready = vaultFolder('ready');
    expect(previewProjectFolder(root, 'ready', []).adds).toEqual([]);
    prepareProjectFolder(ready, 'x');
    expect(readdirSync(ready)).toEqual(['AGENTS.md']);

    const shared = join(temp, 'shared');
    const linked = join(root, 'linked');
    mkdirSync(shared);
    mkdirSync(linked);
    symlinkSync(shared, join(linked, '.agents'));
    prepareProjectFolder(linked, 'linked');
    expect(readdirSync(linked).sort()).toEqual(['.agents', 'AGENTS.md', 'assets']);
    expect(readdirSync(shared)).toEqual([]);
  });

  it('says why a folder cannot be used', () => {
    const used = vaultFolder('used');
    symlinkSync(used, join(root, 'link-to-used'));
    mkdirSync(join(root, 'odd', 'AGENTS.md'), { recursive: true });
    writeFileSync(join(root, 'file'), '');
    const problem = (name: string, parent = root) => previewProjectFolder(parent, name, [used]).problem;
    expect(problem('used')).toBe('used');
    expect(problem('link-to-used')).toBe('used');
    expect(problem('odd')).toBe('unusable');
    expect(problem('file')).toBe('unusable');
    expect(problem('..')).toBe('name');
    expect(problem('x', join(root, 'nope'))).toBe('location');
    expect(problem('x', 'relative')).toBe('location');
  });
});
