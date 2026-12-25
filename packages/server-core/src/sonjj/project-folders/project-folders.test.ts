import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProject, loadProject, updateProject } from '@craft-agent/shared/projects'
import { assertFolderFree, createProjectInFolder, defaultProjectLocation, previewProject, projectFolderInfo } from './index'

let temp: string
let workspace: string
let vault: string

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'project-folders-server-')))
  workspace = join(temp, 'data', 'ws')
  vault = join(temp, 'vault')
  mkdirSync(workspace, { recursive: true })
  mkdirSync(join(vault, 'proxy'), { recursive: true })
  mkdirSync(join(temp, 'elsewhere'))
  writeFileSync(join(vault, 'proxy', 'AGENTS.md'), '---\ndescription: Proxies\n---\n')
  writeFileSync(join(workspace, 'config.json'), JSON.stringify({ id: 'ws', name: 'WS', slug: 'ws', defaults: { workingDirectory: vault }, createdAt: 1, updatedAt: 1 }))
})
afterEach(() => rmSync(temp, { recursive: true, force: true }))

describe('a project in a folder', () => {
  it('goes wherever the user says, and the next one is offered the same place', () => {
    expect(defaultProjectLocation(workspace)).toBe(vault)
    const { slug, name } = createProjectInFolder(workspace, ' Việc riêng ', join(temp, 'elsewhere'))
    expect(name).toBe('Việc riêng')
    expect(loadProject(workspace, slug)?.contentFolder).toBe(join(temp, 'elsewhere', 'viec-rieng'))
    expect(projectFolderInfo(workspace, slug)?.guide?.content).toContain('Việc riêng')
    expect(readdirSync(join(workspace, 'projects', slug))).toEqual(['config.json'])
    expect(defaultProjectLocation(workspace)).toBe(join(temp, 'elsewhere'))
  })

  it('links a folder once, leaving it as it is', () => {
    const { slug } = createProjectInFolder(workspace, 'proxy', vault)
    expect(loadProject(workspace, slug)?.config.description).toBe('Proxies')
    expect(readdirSync(join(vault, 'proxy'))).toEqual(['AGENTS.md'])
    expect(previewProject(workspace, 'proxy', vault).problem).toBe('used')
    expect(() => createProjectInFolder(workspace, 'proxy', vault)).toThrow(/already uses/)
  })

  it('makes nothing when the place is not there', () => {
    expect(() => createProjectInFolder(workspace, 'x', join(temp, 'nope'))).toThrow(/not found/)
    expect(existsSync(join(temp, 'nope'))).toBe(false)
    expect(existsSync(join(workspace, 'projects', 'x'))).toBe(false)
  })

  it('takes ~ for the home of the server', () => {
    expect(previewProject(workspace, 'no-such-folder-here', '~')).toEqual({ path: join(homedir(), 'no-such-folder-here'), exists: false, adds: [] })
  })

  it('does not move to a folder that is not there', () => {
    const { slug } = createProjectInFolder(workspace, 'one', vault)
    writeFileSync(join(vault, 'file'), '')
    for (const name of ['nope', 'file']) {
      expect(() => assertFolderFree(workspace, slug, { workingDirectory: join(vault, name) })).toThrow(/not found/)
    }
    // Everything else can still be changed while its folder is away
    rmSync(join(vault, 'one'), { recursive: true })
    assertFolderFree(workspace, slug, { workingDirectory: join(vault, 'one'), name: 'One' })
  })

  it('does not move to the folder of another project', () => {
    const one = createProjectInFolder(workspace, 'one', vault)
    const two = createProjectInFolder(workspace, 'two', vault)
    symlinkSync(join(vault, 'one'), join(vault, 'link'))
    for (const name of ['one', 'link']) {
      expect(() => assertFolderFree(workspace, two.slug, { workingDirectory: join(vault, name) })).toThrow(/already uses/)
    }
    assertFolderFree(workspace, two.slug, { workingDirectory: join(temp, 'elsewhere') })
    assertFolderFree(workspace, two.slug, { workingDirectory: join(vault, 'two'), name: 'Two' })
    assertFolderFree(workspace, two.slug, { name: 'Two' })

    // Two that share one already can still be renamed, and a project kept in the app may work anywhere
    updateProject(workspace, two.slug, { workingDirectory: join(vault, 'one') })
    assertFolderFree(workspace, two.slug, { workingDirectory: join(vault, 'one'), name: 'Two' })
    const old = createProject(workspace, { name: 'old' })
    assertFolderFree(workspace, old.slug, { workingDirectory: one.workingDirectory })
  })

  it('tells of the folders in assets', () => {
    const { slug } = createProjectInFolder(workspace, 'one', vault)
    mkdirSync(join(vault, 'one', 'assets', 'logos'))
    expect(projectFolderInfo(workspace, slug)?.assetFolders).toEqual([{ name: 'logos', path: join(vault, 'one', 'assets', 'logos') }])
  })
})
