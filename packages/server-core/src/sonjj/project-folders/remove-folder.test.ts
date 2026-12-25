import { afterEach, beforeEach, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProject } from '@craft-agent/shared/projects'
import { createProjectInFolder } from './index'
import { folderSharedWith, trashProjectFolder } from './remove-folder'

let temp: string
let workspace: string
let other: string
let vault: string

function makeWorkspace(name: string, defaults: Record<string, unknown> = {}): string {
  const root = join(temp, 'data', name)
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'config.json'), JSON.stringify({ id: name, name, slug: name, defaults: { workingDirectory: vault, ...defaults }, createdAt: 1, updatedAt: 1 }))
  return root
}
const trash = async (path: string) => renameSync(path, join(temp, 'trashed'))

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'remove-folder-')))
  vault = join(temp, 'vault')
  mkdirSync(join(vault, 'area'), { recursive: true })
  workspace = makeWorkspace('ws')
  other = makeWorkspace('other')
})
afterEach(() => rmSync(temp, { recursive: true, force: true }))

it('moves only the folder of the project to the trash', async () => {
  const { slug } = createProjectInFolder(workspace, 'one', vault)
  createProjectInFolder(workspace, 'one-more', vault)
  expect(folderSharedWith(workspace, slug, [workspace, other])).toBeNull()
  await trashProjectFolder(workspace, slug, trash, [workspace, other])
  expect(existsSync(join(vault, 'one'))).toBe(false)
  expect(existsSync(join(vault, 'one-more', 'AGENTS.md'))).toBe(true)
  expect(existsSync(join(temp, 'trashed', 'AGENTS.md'))).toBe(true)
})

it('refuses a folder that holds something else in use', async () => {
  const area = createProjectInFolder(workspace, 'area', vault)
  const inside = createProjectInFolder(other, 'inside', join(vault, 'area'))
  expect(folderSharedWith(workspace, area.slug, [workspace, other])).toBe(join(vault, 'area', 'inside'))
  await expect(trashProjectFolder(workspace, area.slug, trash, [workspace, other])).rejects.toThrow(/also used/)
  expect(folderSharedWith(other, inside.slug, [workspace, other])).toBeNull()

  const whole = createProjectInFolder(workspace, 'vault', temp)
  expect(folderSharedWith(workspace, whole.slug, [workspace, other])).toBe(vault)
  expect(existsSync(vault)).toBe(true)
})

it('never takes the working directory of a project that keeps its content in the app', async () => {
  const { slug } = createProject(workspace, { name: 'old', workingDirectory: join(vault, 'area') })
  await expect(trashProjectFolder(workspace, slug, trash, [workspace])).rejects.toThrow(/no folder/)
  expect(existsSync(join(vault, 'area'))).toBe(true)
})

it('refuses a folder a workspace loads its skills or sources from', () => {
  const { slug } = createProjectInFolder(workspace, 'one', vault)
  const inside = join(vault, 'one', 'shared')
  mkdirSync(inside)
  for (const defaults of [{ skillsDirectory: inside }, { sourcesDirectory: inside }, { extraSkillDirs: [inside] }]) {
    const user = makeWorkspace(`uses-${Object.keys(defaults)[0]}`, defaults)
    expect(folderSharedWith(workspace, slug, [workspace, user])).toBe(inside)
  }
})

it('leaves a workspace that is not there alone', () => {
  const { slug } = createProjectInFolder(workspace, 'one', vault)
  const gone = join(temp, 'data', 'gone')
  expect(folderSharedWith(workspace, slug, [workspace, gone])).toBeNull()
  expect(existsSync(gone)).toBe(false)
})
