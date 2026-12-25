import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as sharedConfig from '@craft-agent/shared/config'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import type { HandlerFn, RpcServer } from '../../transport/types'
import { registerSettingsHandlers } from '../../handlers/rpc/settings'

// The skill and source folder settings through the workspace settings RPC
describe('workspace settings: skill and source folders', () => {
  let base: string
  let wsRoot: string
  let handlers: Map<string, HandlerFn>
  let refreshed: string[]

  const defaults = () => JSON.parse(readFileSync(join(wsRoot, 'config.json'), 'utf-8')).defaults
  const update = (key: string, value: unknown) => handlers.get(RPC_CHANNELS.workspace.SETTINGS_UPDATE)!({} as never, 'ws', key, value)
  const get = () => handlers.get(RPC_CHANNELS.workspace.SETTINGS_GET)!({} as never, 'ws') as Promise<Record<string, unknown>>
  const folder = (...parts: string[]) => {
    const dir = join(base, ...parts)
    mkdirSync(dir, { recursive: true })
    return dir
  }

  beforeEach(() => {
    base = realpathSync(mkdtempSync(join(tmpdir(), 'settings-folders-')))
    wsRoot = folder('ws')
    writeFileSync(join(wsRoot, 'config.json'), JSON.stringify({
      id: 'ws', name: 'WS', slug: 'ws', defaults: { codingMode: true, lastSessionWorkingDirectory: '/elsewhere' }, createdAt: 1, updatedAt: 1,
    }))
    spyOn(sharedConfig, 'getWorkspaceByNameOrId').mockReturnValue({ id: 'ws', name: 'WS', rootPath: wsRoot, createdAt: 1 } as never)
    handlers = new Map()
    refreshed = []
    const server: RpcServer = {
      handle(channel, handler) { handlers.set(channel, handler) },
      push() {},
      async invokeClient() { return undefined },
      hasClientCapability() { return false },
      findClientsWithCapability() { return [] },
    }
    registerSettingsHandlers(server, {
      sessionManager: { refreshWorkspaceDirectoryPaths: (root: string) => { refreshed.push(root) } },
      platform: { logger: { info() {}, warn() {}, error() {}, debug() {} } },
    } as never)
  })

  afterEach(() => {
    mock.restore()
    rmSync(base, { recursive: true, force: true })
  })

  it('saves a custom folder trimmed, reads it back, and clears it with an empty value', async () => {
    const skills = folder('my-skills')
    await update('skillsDirectory', `  ${skills}  `)
    expect((await get()).skillsDirectory).toBe(skills)
    expect(defaults().codingMode).toBe(true)
    for (const empty of ['  ', null, undefined]) {
      await update('skillsDirectory', skills)
      await update('skillsDirectory', empty)
      expect('skillsDirectory' in defaults()).toBe(false)
      expect((await get()).skillsDirectory).toBeUndefined()
    }
    expect(refreshed).toHaveLength(7)
    expect(new Set(refreshed)).toEqual(new Set([wsRoot]))
  })

  it('rejects a folder that is missing, holds the workspace or is the other setting\'s, and saves nothing', async () => {
    const shared = folder('shared')
    await update('sourcesDirectory', shared)
    const before = defaults()
    await expect(update('skillsDirectory', shared)).rejects.toThrow('cannot overlap')
    await expect(update('skillsDirectory', base)).rejects.toThrow('parent of the workspace')
    await expect(update('skillsDirectory', join(base, 'missing'))).rejects.toThrow()
    expect(defaults()).toEqual(before)
    expect(refreshed).toHaveLength(1)
  })

  it('cleans up the extra skill folders and rejects a new one that is missing', async () => {
    const extra = folder('extra')
    await update('extraSkillDirs', [extra, ' ', `${extra} `])
    expect((await get()).extraSkillDirs).toEqual([extra])
    await expect(update('extraSkillDirs', [extra, join(base, 'missing')])).rejects.toThrow()
    await expect(update('extraSkillDirs', 'nope')).rejects.toThrow('must be a list of paths')
    await update('extraSkillDirs', [])
    expect('extraSkillDirs' in defaults()).toBe(false)
  })

  it('finds the projects\' skill folders while the switch is on, and stores nothing when off', async () => {
    const root = folder('mind')
    folder('mind', 'acme', '.agents', 'skills')
    await update('workingDirectory', root)
    expect((await get()).projectSkillDirs).toBeUndefined()
    await update('scanProjectSkills', true)
    expect(await get()).toMatchObject({ scanProjectSkills: true, projectSkillDirs: [join('acme', '.agents', 'skills')] })
    await expect(update('scanProjectSkills', 'yes')).rejects.toThrow('must be true or false')
    await update('scanProjectSkills', false)
    expect('scanProjectSkills' in defaults()).toBe(false)
    expect((await get()).scanProjectSkills).toBe(false)
  })

  it('forgets the last session\'s folder only when the working directory changes', async () => {
    await update('codingMode', false)
    expect(defaults().lastSessionWorkingDirectory).toBe('/elsewhere')
    expect(refreshed).toEqual([])
    await update('workingDirectory', folder('mind'))
    expect('lastSessionWorkingDirectory' in defaults()).toBe(false)
    expect(refreshed).toEqual([wsRoot])
  })

  it('still rejects an unknown key', async () => {
    await expect(update('nope', 1)).rejects.toThrow('Invalid workspace setting key: nope')
  })
})
