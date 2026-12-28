import { expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProject } from '@craft-agent/shared/projects'

it('lets files in the working directory and the folders of projects open, and no others', () => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'allowed-dirs-')))
  try {
    const root = join(temp, 'ws')
    const real = join(temp, 'elsewhere')
    for (const dir of [root, real, join(temp, 'plain'), join(temp, 'notes')]) mkdirSync(dir)
    symlinkSync(real, join(temp, 'link'))
    symlinkSync(join(temp, 'notes'), join(temp, 'notes-link'))
    writeFileSync(join(root, 'config.json'), JSON.stringify({ id: 'w1', name: 'W', slug: 'w', defaults: { workingDirectory: join(temp, 'notes-link') }, createdAt: 1, updatedAt: 1 }))
    createProject(root, { name: 'a', workingDirectory: join(temp, 'link'), contentInWorkingDirectory: true })
    createProject(root, { name: 'b', workingDirectory: join(temp, 'plain') })
    writeFileSync(join(temp, 'config.json'), JSON.stringify({ workspaces: [{ id: 'w1', name: 'W', rootPath: root, createdAt: 1 }], activeWorkspaceId: 'w1', activeSessionId: null }))
    // The data folder is read once per process
    const script = `const { getWorkspaceAllowedDirs } = await import(${JSON.stringify(join(import.meta.dir, '../../handlers/utils.ts'))}); console.log('DIRS' + JSON.stringify(getWorkspaceAllowedDirs('w1')))`
    const run = Bun.spawnSync([process.execPath, '-e', script], { env: { ...process.env, CRAFT_CONFIG_DIR: temp } })
    const line = run.stdout.toString().split('\n').find(text => text.startsWith('DIRS'))
    expect(line, run.stderr.toString()).toBeDefined()
    expect(JSON.parse(line!.slice(4))).toEqual([root, join(temp, 'notes-link'), join(temp, 'notes'), real])
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})
