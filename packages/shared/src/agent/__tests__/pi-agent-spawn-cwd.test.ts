import { afterEach, beforeEach, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { PiAgent } from '../pi-agent.ts'

let temp: string
beforeEach(() => { temp = mkdtempSync(join(tmpdir(), 'pi-spawn-cwd-')) })
afterEach(() => rmSync(temp, { recursive: true, force: true }))

const spawnCwd = (workingDirectory: string): string => Object.assign(Object.create(PiAgent.prototype), {
  workingDirectory, config: { workspace: { rootPath: temp }, session: { id: 's1' } },
}).resolveSpawnCwd()

it('starts in the working directory, through a link and from the home folder too', () => {
  mkdirSync(join(temp, 'dir'))
  symlinkSync(join(temp, 'dir'), join(temp, 'link'))
  expect(spawnCwd(join(temp, 'dir'))).toBe(join(temp, 'dir'))
  expect(spawnCwd(join(temp, 'link'))).toBe(join(temp, 'link'))
  expect(spawnCwd('~')).toBe(homedir())
})

it('still starts when the working directory is gone: in the folder of the session, else of the workspace', () => {
  expect(spawnCwd(join(temp, 'gone'))).toBe(temp)
  mkdirSync(join(temp, 'sessions', 's1'), { recursive: true })
  expect(spawnCwd(join(temp, 'gone'))).toBe(join(temp, 'sessions', 's1'))
})
