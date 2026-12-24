import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as sharedConfig from '@craft-agent/shared/config'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import type { HandlerFn, RpcServer } from '../../transport/types'
import * as cwdRouter from '../../decisions/cwd-router'
import { registerSettingsHandlers } from './settings'

// The auto working directory switch (`autoWorkingDirectory`) through the workspace settings RPC,
// and the folders holding an AGENTS.md it finds below the working directory, read back for the settings page.
describe('workspace settings: auto working directory', () => {
  let wsRoot: string
  let projectRoot: string
  let handlers: Map<string, HandlerFn>
  const ctx = {} as never

  const config = () => JSON.parse(readFileSync(join(wsRoot, 'config.json'), 'utf-8'))
  const update = (value: unknown, key = 'autoWorkingDirectory') => handlers.get(RPC_CHANNELS.workspace.SETTINGS_UPDATE)!(ctx, 'ws', key, value)
  const get = () => handlers.get(RPC_CHANNELS.workspace.SETTINGS_GET)!(ctx, 'ws') as Promise<Record<string, unknown>>

  beforeEach(() => {
    wsRoot = mkdtempSync(join(tmpdir(), 'settings-auto-cwd-ws-'))
    projectRoot = mkdtempSync(join(tmpdir(), 'settings-auto-cwd-root-'))
    mkdirSync(join(projectRoot, 'projects/acme'), { recursive: true })
    writeFileSync(join(wsRoot, 'config.json'), JSON.stringify({ id: 'ws', name: 'WS', slug: 'ws', defaults: { workingDirectory: projectRoot }, createdAt: 1, updatedAt: 1 }))
    spyOn(sharedConfig, 'getWorkspaceByNameOrId').mockReturnValue({ id: 'ws', name: 'WS', rootPath: wsRoot, createdAt: 1 } as never)
    handlers = new Map()
    const server: RpcServer = {
      handle(channel, handler) { handlers.set(channel, handler) },
      push() {},
      async invokeClient() { return undefined },
      hasClientCapability() { return false },
      findClientsWithCapability() { return [] },
    }
    registerSettingsHandlers(server, { sessionManager: {}, platform: { logger: { info() {}, warn() {}, error() {}, debug() {} } } } as never)
  })

  afterEach(() => {
    mock.restore()
    rmSync(wsRoot, { recursive: true, force: true })
    rmSync(projectRoot, { recursive: true, force: true })
  })

  it('lists the folders holding an AGENTS.md below the working directory, as the model reads them, while the switch is on', async () => {
    mkdirSync(join(projectRoot, 'projects/acme/.agents/skills/deploy'), { recursive: true })
    writeFileSync(join(projectRoot, 'projects/acme/.agents/skills/deploy/SKILL.md'), '---\nname: deploy\n---\n')
    writeFileSync(join(projectRoot, 'projects/acme/AGENTS.md'), '---\ntitle: Acme\ndescription: Storefront API\naliases: [shop]\n---\n# Acme\n')
    mkdirSync(join(projectRoot, 'projects/garden'), { recursive: true })
    writeFileSync(join(projectRoot, 'projects/garden/AGENTS.md'), '# Garden\n')
    // A folder with .agents but no AGENTS.md is not one
    mkdirSync(join(projectRoot, 'projects/notes/.agents'), { recursive: true })
    // A reserved word right below the root is never offered
    mkdirSync(join(projectRoot, 'stay'), { recursive: true })
    writeFileSync(join(projectRoot, 'stay/AGENTS.md'), '---\ndescription: reserved\n---\n')
    expect('autoWorkingDirectoryCandidates' in (await get())).toBe(false)
    await update(true, 'autoWorkingDirectory')
    expect((await get()).autoWorkingDirectoryCandidates).toEqual([
      { path: 'projects/acme', summary: 'Acme — Storefront API (aliases: shop)', skills: 1 },
      { path: 'projects/garden', summary: '', skills: null },
    ])
    // The list is read, never stored
    expect('autoWorkingDirectoryCandidates' in config()).toBe(false)
  })

  it('no longer takes a folder list', async () => {
    await expect(update(['projects/acme: storefront API'], 'autoWorkingDirectoryFolders')).rejects.toThrow()
    expect('autoWorkingDirectoryFolders' in config()).toBe(false)
  })

  it('saves the switch as true and removes it when turned off', async () => {
    expect((await get()).autoWorkingDirectory).toBe(false)
    await update(true, 'autoWorkingDirectory')
    expect(config().autoWorkingDirectory).toBe(true)
    expect((await get()).autoWorkingDirectory).toBe(true)
    await update(false, 'autoWorkingDirectory')
    expect('autoWorkingDirectory' in config()).toBe(false)
    expect((await get()).autoWorkingDirectory).toBe(false)
  })

  it('no longer takes the switch that spelled messages out', async () => {
    await expect(update(true, 'autoWorkingDirectoryInterpret')).rejects.toThrow('Invalid workspace setting key')
  })

  it('has suggestions on unless they are turned off', async () => {
    const key = 'autoWorkingDirectorySuggest'
    expect((await get())[key]).toBe(true)
    await update(false, key)
    expect(config()[key]).toBe(false)
    expect((await get())[key]).toBe(false)
    await update(true, key)
    expect(key in config()).toBe(false)
    await expect(update('false', key)).rejects.toThrow(key)
  })

  it('rejects a switch value that is not a boolean, and reads only true as on', async () => {
    await expect(update('true', 'autoWorkingDirectory')).rejects.toThrow()
    expect('autoWorkingDirectory' in config()).toBe(false)
    // Written by hand (or by an agent) as a string: not on
    writeFileSync(join(wsRoot, 'config.json'), JSON.stringify({ ...config(), autoWorkingDirectory: 'true' }))
    expect((await get()).autoWorkingDirectory).toBe(false)
  })
})
