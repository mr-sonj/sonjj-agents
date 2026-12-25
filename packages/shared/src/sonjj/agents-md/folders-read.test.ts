// Which folders are read for the list: Craft's own cases (prompts/__tests__/developer-context.test.ts,
// context-files.test.ts), for the three levels.

import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import * as fs from 'node:fs';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { contextFilesPrompt } from './index.ts';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A temp folder holding `paths`: files with some text, folders where a path ends in `/`. */
function tree(paths: string[]): string {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'craft-context-files-')));
  tempDirs.push(root);
  for (const path of paths) {
    if (path.endsWith('/')) {
      mkdirSync(join(root, path), { recursive: true });
    } else {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), '# Instructions\n');
    }
  }
  return root;
}

describe('contextFilesPrompt in a git repository', () => {
  it('lists the git root and selected-path context files', () => {
    const { root, packageDir } = createGitFixture();

    const block = contextFilesPrompt(packageDir);

    expect(block).toContain(`- ${join(root, 'CLAUDE.md')} (repository root)`);
    expect(block).toContain(`- ${join(packageDir, 'CLAUDE.md')} (working directory)`);
  });

  // OSS #1140: the whole git root was globbed and capped to the 30 shallowest
  // files before filtering, so a big unrelated tree hid the selected path's files.
  it('lists the root, parent and working folder, never unrelated trees or the subtree', () => {
    const { root, packageDir } = createGitFixture();
    for (let i = 0; i < 40; i++) {
      const dir = join(root, 'other', `p${String(i).padStart(2, '0')}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'CLAUDE.md'), '# Unrelated\n');
    }
    writeFileSync(join(root, 'packages', 'AGENTS.md'), '# Packages\n');
    mkdirSync(join(packageDir, 'src', 'deep'), { recursive: true });
    writeFileSync(join(packageDir, 'src', 'deep', 'claude.md'), '# Deep\n');

    const block = contextFilesPrompt(packageDir);

    expect(block).toContain([
      `- ${join(root, 'CLAUDE.md')} (repository root)`,
      `- ${join(root, 'packages', 'AGENTS.md')} (parent context)`,
      `- ${join(packageDir, 'CLAUDE.md')} (working directory)`,
    ].join('\n'));
    expect(block).not.toContain(join(root, 'other'));
    expect(block).not.toContain('deep');
  });

  it('lists nothing when only folders beside the working folder have context files', () => {
    const { root, packageDir } = createGitFixture();
    rmSync(join(root, 'CLAUDE.md'));
    rmSync(join(packageDir, 'CLAUDE.md'));
    mkdirSync(join(root, 'other'));
    writeFileSync(join(root, 'other', 'CLAUDE.md'), '# Unrelated\n');

    expect(contextFilesPrompt(packageDir)).toBe('');
  });

  it('reads the git root and each folder above the working folder once, and nothing beside or below it', () => {
    const { root, packageDir } = createGitFixture();
    mkdirSync(join(root, 'other', 'deep'), { recursive: true });
    mkdirSync(join(root, 'packages', 'neighbour', 'src'), { recursive: true });
    mkdirSync(join(packageDir, 'src'), { recursive: true });
    const readdir = spyOn(fs, 'readdirSync');

    try {
      contextFilesPrompt(packageDir);

      const read = readdir.mock.calls.map(([dir]) => String(dir));
      const outside = read.filter((dir) => dir !== packageDir && !dir.startsWith(packageDir + sep));
      expect(outside).toEqual([root, join(root, 'packages')]);
      expect(read).not.toContain(join(packageDir, 'src'));
    } finally {
      readdir.mockRestore();
    }
  });
});

function createGitFixture(): { root: string; packageDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'craft-prompt-git-'));
  tempDirs.push(root);
  const packageDir = join(root, 'packages', 'shared');
  mkdirSync(packageDir, { recursive: true });
  writeFileSync(join(root, 'CLAUDE.md'), '# Root instructions\n');
  writeFileSync(join(packageDir, 'CLAUDE.md'), '# Package instructions\n');

  const init = spawnSync('git', ['init'], { cwd: root, encoding: 'utf8' });
  if (init.status !== 0) {
    throw new Error(`git init failed: ${init.stderr}`);
  }

  return { root: realpathSync.native(root), packageDir: realpathSync.native(packageDir) };
}

describe('contextFilesPrompt outside git', () => {
  // The prompt lists the working folder itself, never its subtree
  it('lists the files of a symlinked working folder', () => {
    const root = tree(['real/CLAUDE.md', 'real/sub/CLAUDE.md']);
    const link = join(root, 'link');
    symlinkSync(join(root, 'real'), link);

    const block = contextFilesPrompt(link);

    expect(block).toContain(`working_directory="${link}"`);
    expect(block).toContain(`- ${join(link, 'CLAUDE.md')} (working directory)\n</project_context_files>`);
  });

  it('reads the working folder again on every call', () => {
    const root = tree(['CLAUDE.md', 'pkg/CLAUDE.md']);
    const pkg = join(root, 'pkg');

    expect(contextFilesPrompt(pkg)).toContain(`- ${join(pkg, 'CLAUDE.md')} (working directory)\n</project_context_files>`);

    writeFileSync(join(pkg, 'AGENTS.md'), '# New\n');
    expect(contextFilesPrompt(pkg)).toContain(`- ${join(pkg, 'AGENTS.md')} (working directory)\n- ${join(pkg, 'CLAUDE.md')} (working directory)`);
    expect(contextFilesPrompt(root)).not.toContain('AGENTS.md');
  });
});
