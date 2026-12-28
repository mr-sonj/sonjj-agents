import { afterEach, beforeEach, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { getSessionFilePath, loadSession, writeSessionJsonl, type StoredSession } from '@craft-agent/shared/sessions'
import type { NoteTaskList } from '@craft-agent/shared/sonjj/note-tasks/types'
import { createManagedSession, SessionManager } from '../../sessions/SessionManager'
import { boxesIn } from './boxes'
import { Explorer } from '../files/operations'
import { runNoteTasks, sessionDone } from './index'
import { changeLinks, readLinks, saveSettings } from './saved'

let base: string
let root: string
let ws: string
let sm: SessionManager
/** Another one for each test: sessions are saved through one queue, by id */
let s: string
let count = 0
const note = () => join(root, 'd/a.md')
const links = () => join(ws, 'note-tasks/links.json')

async function until(check: () => boolean) {
  for (let i = 0; i < 200 && !check(); i++) await Bun.sleep(10)
  expect(check()).toBe(true)
}
/** Long enough for a tick that should not come */
const settle = () => Bun.sleep(150)

function seed(id: string) {
  const file = getSessionFilePath(ws, id)
  mkdirSync(dirname(file), { recursive: true })
  const fields = { sessionStatus: 'todo' }
  writeSessionJsonl(file, { id, workspaceRootPath: ws, createdAt: 1, lastUsedAt: 1, messages: [], ...fields } as unknown as StoredSession)
  const workspace = { id: 'ws', name: 'ws', rootPath: ws, createdAt: 1 } as never
  ;(sm as unknown as { sessions: Map<string, unknown> }).sessions.set(id, createManagedSession({ id, createdAt: 1, ...fields } as never, workspace))
}

beforeEach(async () => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'session-done-')))
  root = join(base, 'root')
  ws = join(base, 'ws')
  mkdirSync(join(root, 'd'), { recursive: true })
  mkdirSync(ws)
  writeFileSync(join(ws, 'config.json'), JSON.stringify({ id: 'ws', name: 'WS', slug: 'ws', defaults: { workingDirectory: root }, createdAt: 1, updatedAt: 1 }))
  writeFileSync(note(), '- [ ] A')
  saveSettings(ws, root, { enabled: true, everywhere: false, folders: ['d'], skip: [], follow: [] })
  sm = new SessionManager()
  s = `s${++count}`
  seed(s)
  await changeLinks(ws, async () => ({ links: [{ id: 'l', sessionId: s, boxes: [boxesIn('/d/a.md', '- [ ] A')[0]!.ref] }], result: null }))
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

const text = () => readFileSync(note(), 'utf8')

test('done by status ticks the note', async () => {
  await sm.setSessionStatus(s, 'done')
  await until(() => readLinks(ws).length === 0)
  expect(text()).toBe('- [x] A')
})

test('done by dragging the card ticks the note', async () => {
  await sm.setKanbanColumn(s, 'done')
  await until(() => readLinks(ws).length === 0)
  expect(text()).toBe('- [x] A')
})

test('both at once: ticked, and nothing missing', async () => {
  await Promise.all([sm.setKanbanColumn(s, 'done'), sm.setSessionStatus(s, 'done')])
  await until(() => readLinks(ws).length === 0)
  await settle()
  expect([text(), readLinks(ws)]).toEqual(['- [x] A', []])
})

test('other statuses leave the note alone', async () => {
  for (const status of ['cancelled', 'needs-review', 'in-progress', '']) await sm.setSessionStatus(s, status)
  await sm.setKanbanColumn(s, 'in-progress')
  await settle()
  expect([text(), readLinks(ws).length]).toEqual(['- [ ] A', 1])
})

test('back from done leaves the tick', async () => {
  await sm.setSessionStatus(s, 'done')
  await until(() => text() === '- [x] A')
  await sm.setSessionStatus(s, 'todo')
  await settle()
  expect(text()).toBe('- [x] A')
})

test('a missing box is kept, to try again', async () => {
  writeFileSync(note(), '- [ ] B')
  await sm.setSessionStatus(s, 'done')
  await until(() => readLinks(ws)[0]?.notTicked === true)
  expect(text()).toBe('- [ ] B')
  writeFileSync(note(), '- [ ] A')
  await sm.setSessionStatus(s, 'done')
  await until(() => readLinks(ws).length === 0)
  expect(text()).toBe('- [x] A')
})

test('a folder that is gone keeps the link', async () => {
  for (const [from, to] of [[join(root, 'd'), join(root, 'away')], [root, join(base, 'away')]] as const) {
    renameSync(from, to)
    await sessionDone(ws, s, () => {})
    expect(readLinks(ws)).toMatchObject([{ sessionId: s, notTicked: true }])
    renameSync(to, from)
  }
  await sessionDone(ws, s, () => {})
  expect([text(), readLinks(ws)]).toEqual(['- [x] A', []])
})

test('a broken links file stops nothing, and stays', async () => {
  writeFileSync(links(), '{')
  const warnings: string[] = []
  await sessionDone(ws, s, message => { warnings.push(message) })
  expect(warnings).toHaveLength(1)
  await sm.setSessionStatus(s, 'done')
  await settle()
  expect(loadSession(ws, s)?.sessionStatus).toBe('done')
  expect(readFileSync(links(), 'utf8')).toBe('{')
})

test('a session without a link reads and writes nothing', async () => {
  rmSync(join(ws, 'note-tasks'), { recursive: true })
  await sm.setSessionStatus(s, 'done')
  await settle()
  expect(existsSync(join(ws, 'note-tasks'))).toBe(false)
  expect(text()).toBe('- [ ] A')
})

test('the list waits for the ticks under way', async () => {
  writeFileSync(note(), '- [ ] A\n- [ ] B')
  const done = sessionDone(ws, s, () => {})
  const list = await runNoteTasks(root, ws, new Explorer(root, ws, async () => {}, () => []), { op: 'noteTasksList' }, async () => '') as NoteTaskList
  expect(list.notes[0]!.tasks.map(task => task.title)).toEqual(['B'])
  await done
})

test('turned off, notes are left alone and the link stays', async () => {
  saveSettings(ws, root, { enabled: false, everywhere: true, folders: [], skip: [], follow: [] })
  await sessionDone(ws, s, () => {})
  expect(text()).toBe('- [ ] A')
  expect(readLinks(ws)).toMatchObject([{ sessionId: s }])
  expect(readLinks(ws)[0]!.notTicked).toBeUndefined()
})

const listed = () => runNoteTasks(root, ws, new Explorer(root, ws, async () => {}, () => []), { op: 'noteTasksList' }, async () => '') as Promise<NoteTaskList>
const turn = (enabled: boolean) => saveSettings(ws, root, { enabled, everywhere: false, folders: ['d'], skip: [], follow: [] })

test.each(['status', 'card'])('done by %s while turned off is ticked once it is on again', async by => {
  turn(false)
  if (by === 'status') await sm.setSessionStatus(s, 'done')
  else await sm.setKanbanColumn(s, 'done')
  await settle()
  await listed()
  expect([text(), readLinks(ws).length]).toEqual(['- [ ] A', 1])
  turn(true)
  expect((await listed()).notes).toEqual([])
  expect([text(), readLinks(ws)]).toEqual(['- [x] A', []])
})

test('done while turned off, with the box gone: the list says so', async () => {
  turn(false)
  await sm.setSessionStatus(s, 'done')
  await settle()
  writeFileSync(note(), '- [ ] B')
  turn(true)
  expect((await listed()).notTicked).toMatchObject([{ sessionId: s, texts: ['A'] }])
  expect(text()).toBe('- [ ] B')
})

test('a session that is not done, or was deleted, ticks nothing when listed', async () => {
  await listed()
  expect([text(), readLinks(ws).length]).toEqual(['- [ ] A', 1])
  rmSync(dirname(getSessionFilePath(ws, s)), { recursive: true })
  await listed()
  expect(text()).toBe('- [ ] A')
})
