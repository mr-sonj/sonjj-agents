import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { adoptCraftData, repointPaths, repointSessionHeader } from './index';
import { resolveShownPath } from './shown-path';

let home: string;
const old = (...p: string[]) => join(home, '.craft-agent', ...p);
const own = (...p: string[]) => join(home, '.sonjj-agents', ...p);
function put(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'data-folder-'));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

function seed() {
  put(old('config.json'), JSON.stringify({ workspaces: [{ rootPath: '~/.craft-agent/workspaces/a' }, { rootPath: '~/elsewhere' }] }));
  put(old('credentials.enc'), 'secret');
  chmodSync(old('credentials.enc'), 0o600);
  put(old('.server.lock'), '1');
  put(old('logs/main.log'), 'log');
  put(old('workspaces/a/skills/s/SKILL.md'), `Read ${old('docs/x.md')}`);
  symlinkSync('SKILL.md', old('workspaces/a/skills/s/link'));
  const header = { id: 's1', sdkSessionId: 'x', workspaceRootPath: '~/.craft-agent/workspaces/a', sdkCwd: '~/.craft-agent/workspaces/a/sessions/s1' };
  put(old('workspaces/a/sessions/s1/session.jsonl'), `${JSON.stringify(header)}\n{"content":"see ~/.craft-agent/config.json"}\n`);
  put(old('workspaces/a/sessions/s1/data/out.json'), '{"p":"~/.craft-agent/x"}');
}

describe('adoptCraftData', () => {
  it('copies the folder, points settings at the copy and leaves the original alone', () => {
    seed();
    const before = readFileSync(old('config.json'), 'utf8');
    const env: NodeJS.ProcessEnv = {};
    expect(adoptCraftData(env, home)).toBe('copied');
    expect(env.CRAFT_CONFIG_DIR).toBeUndefined();
    expect(JSON.parse(readFileSync(own('config.json'), 'utf8')).workspaces.map((w: { rootPath: string }) => w.rootPath))
      .toEqual(['~/.sonjj-agents/workspaces/a', '~/elsewhere']);
    expect(readFileSync(own('workspaces/a/skills/s/SKILL.md'), 'utf8')).toBe(`Read ${own('docs/x.md')}`);
    expect(lstatSync(own('workspaces/a/skills/s/link')).isSymbolicLink()).toBe(true);
    if (process.platform !== 'win32') expect(statSync(own('credentials.enc')).mode & 0o777).toBe(0o600);
    expect(existsSync(own('.server.lock'))).toBe(false);
    expect(existsSync(own('logs'))).toBe(false);
    expect(readFileSync(old('config.json'), 'utf8')).toBe(before);
    expect(readdirSync(home).sort()).toEqual(['.craft-agent', '.sonjj-agents']);
  });

  it('keeps chats readable and resumable', () => {
    seed();
    const mtime = statSync(old('workspaces/a/sessions/s1/session.jsonl')).mtimeMs;
    adoptCraftData({}, home);
    const file = own('workspaces/a/sessions/s1/session.jsonl');
    const [header, message] = readFileSync(file, 'utf8').split('\n');
    expect(JSON.parse(header!)).toMatchObject({
      workspaceRootPath: '~/.sonjj-agents/workspaces/a',
      sdkCwd: '~/.craft-agent/workspaces/a/sessions/s1',
    });
    expect(message).toBe('{"content":"see ~/.craft-agent/config.json"}');
    expect(readFileSync(own('workspaces/a/sessions/s1/data/out.json'), 'utf8')).toBe('{"p":"~/.craft-agent/x"}');
    expect(Math.abs(statSync(file).mtimeMs - mtime)).toBeLessThan(5);
  });

  it('runs once, and not with a folder of your own or nothing to copy', () => {
    expect(adoptCraftData({}, home)).toBe('fresh');
    seed();
    expect(adoptCraftData({ CRAFT_CONFIG_DIR: '/x' }, home)).toBe('custom');
    expect(existsSync(own())).toBe(false);
    expect(adoptCraftData({}, home)).toBe('copied');
    put(own('config.json'), '{}');
    expect(adoptCraftData({}, home)).toBe('present');
    expect(readFileSync(own('config.json'), 'utf8')).toBe('{}');
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('stays on the old folder when the copy fails', () => {
    seed();
    chmodSync(old('credentials.enc'), 0);
    const env: NodeJS.ProcessEnv = {};
    expect(adoptCraftData(env, home)).toBe('failed');
    expect(env.CRAFT_CONFIG_DIR).toBe(old());
    expect(readdirSync(home)).toEqual(['.craft-agent']);
  });
});

describe('paths', () => {
  it('finds the folder named in prompts when the data is elsewhere', () => {
    const env = { CRAFT_CONFIG_DIR: '/srv/data/' };
    expect(resolveShownPath('~/.sonjj-agents/docs/pages.md', env)).toBe('/srv/data/docs/pages.md');
    expect(resolveShownPath('~/.sonjj-agents', env)).toBe('/srv/data');
    expect(resolveShownPath('~/.sonjj-agents-2/x', env)).toBe('~/.sonjj-agents-2/x');
    expect(resolveShownPath('~/.sonjj-agents/docs/pages.md', {})).toBe('~/.sonjj-agents/docs/pages.md');
  });

  it('repoints only the data folder itself', () => {
    expect(repointPaths('~/.craft-agent-server/x ~/.craft-agent/x $HOME/.craft-agent /h/me/.craft-agent/y ./.craft-agent/z', '/h/me'))
      .toBe('~/.craft-agent-server/x ~/.sonjj-agents/x $HOME/.sonjj-agents /h/me/.sonjj-agents/y ./.craft-agent/z');
    const win = 'C:\\Users\\me';
    expect(JSON.parse(repointPaths(JSON.stringify({ p: `${win}\\.craft-agent\\w` }), win)).p).toBe(`${win}\\.sonjj-agents\\w`);
  });

  it('moves the working folder of a chat that has not started', () => {
    expect(JSON.parse(repointSessionHeader('{"sdkCwd":"~/.craft-agent/a"}', '/h')).sdkCwd).toBe('~/.sonjj-agents/a');
    expect(JSON.parse(repointSessionHeader('{"sdkSessionId":"x","workingDirectory":"~/.craft-agent/a"}', '/h')))
      .toEqual({ sdkSessionId: 'x', workingDirectory: '~/.sonjj-agents/a', sdkCwd: '~/.craft-agent/a' });
  });
});
