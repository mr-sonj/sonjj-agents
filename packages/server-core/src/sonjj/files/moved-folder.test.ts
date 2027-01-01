import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SessionManager } from '../../sessions/SessionManager'
import { chatsFollow, followerOf } from './moved-folder'

let base: string
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'moved-')))
  mkdirSync(join(base, 'root/work/app/src'), { recursive: true })
  mkdirSync(join(base, 'root/workshop'))
  symlinkSync(join(base, 'root'), join(base, 'link'))
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

test('a folder, and those in it, by any path; not one with a longer name', () => {
  const at = (path: string) => join(base, path)
  const moved = followerOf(at('link/work'), ['link/work', 'root/work/app', 'root/workshop', 'root'].map(at))(at('link/done'))
  expect(['link/work', 'root/work/app', 'root/workshop', 'root'].map(path => moved(at(path)))).toEqual([at('link/done'), at('link/done/app'), null, null])
})

test('the chats in it work on in the new place, and the next new chat starts there', () => {
  const ws = join(base, 'ws')
  const [from, to] = [join(base, 'root/work'), join(base, 'root/done')]
  mkdirSync(ws)
  writeFileSync(join(ws, 'config.json'), JSON.stringify({ id: 'w', name: 'W', slug: 'w', defaults: { workingDirectory: join(base, 'root'), lastSessionWorkingDirectory: join(from, 'app') } }))
  const sm = new SessionManager()
  const inside = sm as any
  const events: unknown[] = []
  const saved: string[] = []
  const told: string[] = []
  inside.sendEvent = (event: unknown) => events.push(event)
  inside.persistSession = ({ id }: { id: string }) => saved.push(id)
  const add = (id: string, workingDirectory: string, more = {}) => inside.sessions.set(id, { id, messages: [], workingDirectory, sdkCwd: workingDirectory, workingDirectoryOrigin: 'auto', workspace: { id: 'w', rootPath: ws }, ...more })
  add('new', join(from, 'app'))
  add('old', from, { sdkSessionId: 'x', agent: { updateWorkingDirectory: (path: string) => told.push(path) } })
  add('other', join(base, 'root/workshop'))

  const follow = chatsFollow(from, sm, [ws])
  renameSync(from, to)
  follow(to)

  const of = (id: string) => inside.sessions.get(id)
  expect([of('new').workingDirectory, of('new').sdkCwd, of('new').workingDirectoryOrigin]).toEqual([join(to, 'app'), join(to, 'app'), 'auto'])
  // Its transcript is filed under the old path
  expect([of('old').workingDirectory, of('old').sdkCwd, told]).toEqual([to, from, [to]])
  expect(saved).toEqual(['new', 'old'])
  expect(events).toHaveLength(2)
  expect(JSON.parse(readFileSync(join(ws, 'config.json'), 'utf8')).defaults.lastSessionWorkingDirectory).toBe(join(to, 'app'))
})
