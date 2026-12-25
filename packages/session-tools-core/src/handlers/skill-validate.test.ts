import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { SessionToolContext } from '../context.ts';
import { handleSkillValidate } from './skill-validate.ts';

const SKILL_MD = '---\nname: Extra Skill\ndescription: A skill from an extra folder\n---\n\nDo the thing.\n';

let tempDir: string;
let workspacePath: string;
let projectPath: string;

function createCtx(): SessionToolContext {
  return {
    sessionId: 'test-session',
    workspacePath,
    workingDirectory: projectPath,
    fs: {
      exists: (path: string) => existsSync(path),
      readFile: (path: string) => readFileSync(path, 'utf-8'),
    },
  } as unknown as SessionToolContext;
}

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'skill-validate-test-'));
  workspacePath = join(tempDir, 'workspace');
  projectPath = join(tempDir, 'project');
  mkdirSync(workspacePath, { recursive: true });
  mkdirSync(projectPath, { recursive: true });
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

describe('skill_validate with extra skill folders', () => {
  it('validates a skill found in an extra folder', async () => {
    const skillDir = join(tempDir, 'repos', 'one', '.agents', 'skills', 'extra-skill');
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, 'SKILL.md'), SKILL_MD);
    writeFileSync(
      join(workspacePath, 'config.json'),
      JSON.stringify({ defaults: { extraSkillDirs: [join(tempDir, 'repos', 'one', '.agents', 'skills')] } })
    );

    const result = await handleSkillValidate(createCtx(), { skillSlug: 'extra-skill' });

    expect(result.isError).toBe(false);
    expect(result.content[0]?.text).toContain(`Validated from extra tier: ${join(skillDir, 'SKILL.md')}`);
  });

  it('lists the extra folders it searched when the skill is missing', async () => {
    const extraDir = join(tempDir, 'extra');
    mkdirSync(extraDir);
    writeFileSync(join(workspacePath, 'config.json'), JSON.stringify({ defaults: { extraSkillDirs: [extraDir] } }));

    const result = await handleSkillValidate(createCtx(), { skillSlug: 'missing-skill' });

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain(`${join(extraDir, 'missing-skill', 'SKILL.md')} (extra)`);
  });
});

describe('skill_validate in a session of a project with its own folder', () => {
  it('finds the skill in that folder, whatever folder the session is in', async () => {
    const folder = join(tempDir, 'vault', 'proxy');
    const skillDir = join(folder, '.agents', 'skills', 'gateway');
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, 'SKILL.md'), SKILL_MD);
    mkdirSync(join(workspacePath, 'projects', 'proxy'), { recursive: true });
    const config = { id: 'proj_1', slug: 'proxy', name: 'proxy', workingDirectory: folder };
    mkdirSync(join(workspacePath, 'sessions', 'test-session'), { recursive: true });
    writeFileSync(join(workspacePath, 'sessions', 'test-session', 'session.jsonl'), `${JSON.stringify({ id: 'test-session', projectId: 'proj_1' })}\n`);

    writeFileSync(join(workspacePath, 'projects', 'proxy', 'config.json'), JSON.stringify(config));
    expect((await handleSkillValidate(createCtx(), { skillSlug: 'gateway' })).isError).toBe(true);

    writeFileSync(join(workspacePath, 'projects', 'proxy', 'config.json'), JSON.stringify({ ...config, contentInWorkingDirectory: true }));
    const result = await handleSkillValidate(createCtx(), { skillSlug: 'gateway' });
    expect(result.isError).toBe(false);
    expect(result.content[0]?.text).toContain(`Validated from project tier: ${join(skillDir, 'SKILL.md')}`);
  });
});
