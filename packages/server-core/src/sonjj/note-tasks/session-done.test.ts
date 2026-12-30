import { afterEach, beforeEach, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { getSessionFilePath, loadSession, writeSessionJsonl, type StoredSession } from '@craft-agent/shared/sessions'
import type { NoteTaskList } from '@craft-agent/shared/sonjj/note-tasks/types'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { loadStatusConfig, saveStatusConfig } from '@craft-agent/shared/statuses'
import { registerSessionsHandlers } from '../../handlers/rpc/sessions'
import { createManagedSession, SessionManager, setSessionPlatform } from '../../sessions/SessionManager'
import { boxesIn } from './boxes'
import { Explorer } from '../files/operations'
import { runNoteTasks, sessionDone, sessionStopped, statusSetter } from './index'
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
  saveSettings(ws, root, { enabled: true, everywhere: false, folders: ['d'], skip: [] })
  sm = new SessionManager()
  s = `s${++count}`
  seed(s)
  await changeLinks(ws, async () => ({ links: [{ id: 'l', sessionId: s, boxes: [boxesIn('/d/a.md', '- [ ] A')[0]!.ref] }], result: null }))
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

/** All boxes, and the links know */
const isTicked = () => readLinks(ws).every(link => link.ticked)
const text = () => readFileSync(note(), 'utf8')

test('done by status ticks the note', async () => {
  await sm.setSessionStatus(s, 'done')
  await until(isTicked)
  expect(text()).toBe('- [x] A')
})

test('done by dragging the card ticks the note', async () => {
  await sm.setKanbanColumn(s, 'done')
  await until(isTicked)
  expect(text()).toBe('- [x] A')
})

test('both at once: ticked, and nothing missing', async () => {
  await Promise.all([sm.setKanbanColumn(s, 'done'), sm.setSessionStatus(s, 'done')])
  await until(isTicked)
  await settle()
  expect([text(), isTicked()]).toEqual(['- [x] A', true])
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
  await until(isTicked)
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
  expect([text(), isTicked()]).toEqual(['- [x] A', true])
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
  const list = await runNoteTasks(root, ws, new Explorer(root, ws, async () => {}, () => []), { op: 'noteTasksList' }, async () => '', statusSetter(ws, sm)) as NoteTaskList
  expect(list.notes[0]!.tasks.map(task => task.title)).toEqual(['B'])
  await done
})

test('turned off, notes are left alone and the link stays', async () => {
  saveSettings(ws, root, { enabled: false, everywhere: true, folders: [], skip: [] })
  await sessionDone(ws, s, () => {})
  expect(text()).toBe('- [ ] A')
  expect(readLinks(ws)).toMatchObject([{ sessionId: s }])
  expect(readLinks(ws)[0]!.notTicked).toBeUndefined()
})

const listed = () => runNoteTasks(root, ws, new Explorer(root, ws, async () => {}, () => []), { op: 'noteTasksList' }, async () => '', statusSetter(ws, sm)) as Promise<NoteTaskList>
const turn = (enabled: boolean) => saveSettings(ws, root, { enabled, everywhere: false, folders: ['d'], skip: [] })

test.each(['status', 'card'])('done by %s while turned off is ticked once it is on again', async by => {
  turn(false)
  if (by === 'status') await sm.setSessionStatus(s, 'done')
  else await sm.setKanbanColumn(s, 'done')
  await settle()
  await listed()
  expect([text(), readLinks(ws).length]).toEqual(['- [ ] A', 1])
  turn(true)
  expect((await listed()).notes).toEqual([])
  expect([text(), isTicked()]).toEqual(['- [x] A', true])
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

const status = () => loadSession(ws, s)?.sessionStatus
const seen = async () => { await listed(); await settle(); return [text(), status()] }

test('ticked in the note, by whoever: the chat is done', async () => {
  writeFileSync(note(), '- [x] A')
  expect(await seen()).toEqual(['- [x] A', 'done'])
})

test('ticked and opened again in the list: the same chat goes along', async () => {
  const box = boxesIn('/d/a.md', '- [ ] A')[0]!.ref
  const ask = (request: object) => runNoteTasks(root, ws, new Explorer(root, ws, async () => {}, () => []), request as never, async () => '', statusSetter(ws, sm))
  const { version } = (await listed()).notes[0]!
  expect(await ask({ op: 'noteTasksTick', box, line: 1, version })).toBe(true)
  expect(await seen()).toEqual(['- [x] A', 'done'])
  expect((await listed()).ticked).toMatchObject([{ sessionId: s }])
  expect(await ask({ op: 'noteTasksUntick', box, line: 1 })).toBe(true)
  expect(await seen()).toEqual(['- [ ] A', 'todo'])
  // Nothing ticks it again by itself
  expect(await seen()).toEqual(['- [ ] A', 'todo'])
  expect((await listed()).notes[0]!.tasks[0]!.sessionId).toBe(s)
  await sm.setSessionStatus(s, 'done')
  await until(isTicked)
  expect(text()).toBe('- [x] A')
})

test('opened again after the card was dragged to Done: it leaves that column', async () => {
  await sm.setKanbanColumn(s, 'done')
  await until(isTicked)
  await settle()
  expect(status()).toBe('done')
  writeFileSync(note(), '- [ ] A')
  expect(await seen()).toEqual(['- [ ] A', 'todo'])
  expect(loadSession(ws, s)?.kanbanColumn).toBeUndefined()
})

test('a chat opened again by hand is not done at once because of its old ticks', async () => {
  await sm.setSessionStatus(s, 'done')
  await until(isTicked)
  await sm.setSessionStatus(s, 'todo')
  expect(await seen()).toEqual(['- [x] A', 'todo'])
})

test('done only once all boxes of the chat are ticked', async () => {
  const all = '- [ ] A\n\t- [ ] B'
  const [a] = boxesIn('/d/a.md', all)
  await changeLinks(ws, async () => ({ links: [{ id: 'l', sessionId: s, boxes: [a!.ref, a!.children[0]!.ref] }], result: null }))
  writeFileSync(note(), '- [ ] A\n\t- [x] B')
  expect((await seen())[1]).toBe('todo')
  writeFileSync(note(), '- [x] A\n\t- [x] B')
  expect((await seen())[1]).toBe('done')
  // One of them again
  writeFileSync(note(), '- [x] A\n\t- [ ] B')
  expect(await seen()).toEqual(['- [x] A\n\t- [ ] B', 'todo'])
})

test('a parent that stays open because of a step outside the chat does not open the chat again', async () => {
  const all = '- [ ] A\n\t- [ ] B\n\t- [ ] C'
  const [a] = boxesIn('/d/a.md', all)
  writeFileSync(note(), all)
  await changeLinks(ws, async () => ({ links: [{ id: 'l', sessionId: s, boxes: [a!.ref, a!.children[0]!.ref] }], result: null }))
  await sm.setSessionStatus(s, 'done')
  await until(isTicked)
  expect(await seen()).toEqual(['- [ ] A\n\t- [x] B\n\t- [ ] C', 'done'])
})

test('a note that is gone changes no chat', async () => {
  await sm.setSessionStatus(s, 'done')
  await until(isTicked)
  renameSync(join(root, 'd'), join(root, 'away'))
  await listed()
  await settle()
  expect(status()).toBe('done')
})

test('a deleted chat leaves the note, is still known, and makes room for another', async () => {
  await listed()
  rmSync(dirname(getSessionFilePath(ws, s)), { recursive: true })
  const [task] = (await listed()).notes[0]!.tasks
  expect(task!.sessionId).toBeUndefined()
  expect(task!.lastChat).toMatchObject({ sessionId: s, status: 'todo', gone: true })
  seed('next')
  await runNoteTasks(root, ws, new Explorer(root, ws, async () => {}, () => []), { op: 'noteTasksLink', sessionId: 'next', boxes: [task!.ref] }, async () => '', statusSetter(ws, sm))
  expect(readLinks(ws).map(link => link.sessionId)).toEqual(['next'])
  expect((await listed()).notes[0]!.tasks[0]).toMatchObject({ sessionId: 'next' })
})

test('the box of a cancelled chat is free again, and ticking it does not finish that chat', async () => {
  await sm.setSessionStatus(s, 'cancelled')
  const [task] = (await listed()).notes[0]!.tasks
  expect([task!.sessionId, task!.lastChat?.status]).toEqual([undefined, 'cancelled'])
  writeFileSync(note(), '- [x] A')
  expect(await seen()).toEqual(['- [x] A', 'cancelled'])
})

test('when the agent stops, the chat waits for the user, unless it is over', async () => {
  const stop = (now: string) => sessionStopped(ws, s, now, statusSetter(ws, sm), (_, error) => { throw error })
  await stop('todo')
  expect(status()).toBe('needs-review')
  for (const over of ['done', 'cancelled']) {
    await sm.setSessionStatus(s, over)
    await stop(over)
    expect(status()).toBe(over)
  }
})

test('a chat that is not from a note stays as it is when its agent stops', async () => {
  seed('other')
  await sessionStopped(ws, 'other', 'todo', statusSetter(ws, sm), () => {})
  expect(loadSession(ws, 'other')?.sessionStatus).toBe('todo')
})

test('SessionManager tells when the agent stops', async () => {
  await (sm as unknown as { onProcessingStopped(id: string, reason: string): Promise<void> }).onProcessingStopped(s, 'interrupted')
  await until(() => status() === 'needs-review')
})

const link = (sessionId: string, boxes: unknown[]) => runNoteTasks(root, ws, new Explorer(root, ws, async () => {}, () => []), { op: 'noteTasksLink', sessionId, boxes } as never, async () => '', statusSetter(ws, sm))
const folder = () => dirname(getSessionFilePath(ws, s))

test('chat deleted after it was done, box opened again: another chat can be started and finished', async () => {
  // For what is ticked to be listed
  saveSettings(ws, root, { enabled: true, everywhere: false, folders: ['d'], skip: [] })
  await sm.setSessionStatus(s, 'done')
  await until(isTicked)
  rmSync(folder(), { recursive: true })
  expect((await listed()).ticked).toMatchObject([{ lastChat: { sessionId: s, status: 'done', gone: true } }])
  writeFileSync(note(), '- [ ] A')
  const [task] = (await listed()).notes[0]!.tasks
  expect([task!.sessionId, task!.lastChat?.gone]).toEqual([undefined, true])
  seed(`${s}-new`)
  await link(`${s}-new`, [task!.ref])
  await sm.setSessionStatus(`${s}-new`, 'done')
  await until(isTicked)
  expect((await listed()).ticked).toMatchObject([{ sessionId: `${s}-new` }])
  expect(text()).toBe('- [x] A')
})

test('box opened while its chat was away: once back, the chat is opened too, and the box is not ticked again', async () => {
  await sm.setSessionStatus(s, 'done')
  await until(isTicked)
  renameSync(folder(), join(base, 'away'))
  writeFileSync(note(), '- [ ] A')
  await listed()
  renameSync(join(base, 'away'), folder())
  expect(await seen()).toEqual(['- [ ] A', 'todo'])
})

test('a chat that comes back after another took its box does nothing to it', async () => {
  await sm.setSessionStatus(s, 'done')
  await until(isTicked)
  renameSync(folder(), join(base, 'away'))
  writeFileSync(note(), '- [ ] A')
  const [task] = (await listed()).notes[0]!.tasks
  seed(`${s}-new`)
  await link(`${s}-new`, [task!.ref])
  renameSync(join(base, 'away'), folder())
  expect(await seen()).toEqual(['- [ ] A', 'done'])
  expect((await listed()).notes[0]!.tasks[0]!.sessionId).toBe(`${s}-new`)
})

test('unlinked from a chat that is still there: another can be started, and the old one is left alone', async () => {
  const [task] = (await listed()).notes[0]!.tasks
  seed(`${s}-new`)
  await expect(link(`${s}-new`, [task!.ref])).rejects.toThrow()
  await runNoteTasks(root, ws, new Explorer(root, ws, async () => {}, () => []), { op: 'noteTasksUnlink', sessionId: s } as never, async () => '', statusSetter(ws, sm))
  await link(`${s}-new`, [task!.ref])
  writeFileSync(note(), '- [x] A')
  await seen()
  expect([status(), loadSession(ws, `${s}-new`)?.sessionStatus]).toEqual(['todo', 'done'])
})

const unlink = (box?: unknown) => runNoteTasks(root, ws, new Explorer(root, ws, async () => {}, () => []), { op: 'noteTasksUnlink', sessionId: s, box } as never, async () => '', statusSetter(ws, sm))
const column = () => loadSession(ws, s)?.kanbanColumn

test('dragged to Done by mistake and back: to do again, and it can wait for the user', async () => {
  await sm.setKanbanColumn(s, 'done')
  await until(() => status() === 'done')
  await sm.setKanbanColumn(s, 'in-progress')
  await until(() => status() === 'todo')
  await settle()
  expect(column()).toBe('in-progress')
  await sessionStopped(ws, s, 'todo', statusSetter(ws, sm), () => {})
  expect(status()).toBe('needs-review')
})

test('a chat that is not from a note keeps its status when its card is dragged', async () => {
  await unlink()
  await sm.setSessionStatus(s, 'done')
  await sm.setKanbanColumn(s, 'todo')
  await settle()
  expect(status()).toBe('done')
})

test('a status of its own for the Done column stays, whichever comes first', async () => {
  const drop = () => [sm.setKanbanColumn(s, 'done'), sm.setSessionStatus(s, 'shipped')]
  await Promise.all(drop())
  await until(isTicked)
  await settle()
  expect([status(), column(), text()]).toEqual(['shipped', 'done', '- [x] A'])
  await sm.setSessionStatus(s, 'todo')
  await sm.setKanbanColumn(s, 'done')
  await sm.setSessionStatus(s, 'shipped')
  await settle()
  expect([status(), column()]).toEqual(['shipped', 'done'])
})

test('a chat that waits for the user leaves the Done column', async () => {
  await sm.setKanbanColumn(s, 'done')
  await until(() => status() === 'done')
  await sm.setSessionStatus(s, 'in-progress')
  await sessionStopped(ws, s, 'in-progress', statusSetter(ws, sm), (_, error) => { throw error })
  await settle()
  expect([status(), column()]).toEqual(['needs-review', undefined])
})

test('a box opened again stays open while its chat is on disk but not loaded', async () => {
  await sm.setSessionStatus(s, 'done')
  await until(isTicked)
  await settle()
  const sessions = (sm as unknown as { sessions: Map<string, unknown> }).sessions
  const managed = sessions.get(s)
  sessions.delete(s)
  writeFileSync(note(), '- [ ] A')
  await listed()
  expect(await seen()).toEqual(['- [ ] A', 'done'])
  // Once it is loaded it hears of it
  sessions.set(s, managed)
  expect(await seen()).toEqual(['- [ ] A', 'todo'])
})

test('unlinking a box frees it and its steps, the others stay with the chat', async () => {
  const written = '- [ ] A\n  - [ ] A1\n- [ ] B'
  writeFileSync(note(), written)
  const [a, b] = boxesIn('/d/a.md', written)
  await changeLinks(ws, async () => ({ links: [{ id: 'l', sessionId: s, boxes: [a!.ref, a!.children[0]!.ref, b!.ref] }], result: null }))
  await unlink(a!.ref)
  const [first, second] = (await listed()).notes[0]!.tasks
  expect([first!.sessionId, first!.children[0]!.sessionId, second!.sessionId]).toEqual([undefined, undefined, s])
  await sm.setSessionStatus(s, 'done')
  await until(isTicked)
  expect(text()).toBe('- [ ] A\n  - [ ] A1\n- [x] B')
  await unlink(b!.ref)
  expect(readLinks(ws)).toEqual([])
})

test.each(['plan', 'sign-in'])('the chat waits for the user when its agent stops for a %s', async what => {
  const inner = sm as unknown as { sessions: Map<string, any>; getOrCreateAgent(managed: unknown): Promise<any> }
  const managed = inner.sessions.get(s)
  setSessionPlatform({ appRootPath: join(import.meta.dir, '../../../../..'), resourcesPath: base, isPackaged: false, logger: console } as never)
  const agent = await inner.getOrCreateAgent(managed)
  agent.interruptForHandoff = () => {}
  managed.isProcessing = true
  try {
    if (what === 'plan') {
      writeFileSync(join(base, 'plan.md'), '# Plan')
      await agent.onPlanSubmitted(join(base, 'plan.md'))
    } else agent.onAuthRequest({ requestId: 'r', type: 'credential', sourceSlug: 'x', sourceName: 'X', sessionId: s, mode: 'bearer' })
    await until(() => status() === 'needs-review')
  } finally {
    managed.agent = null
    agent.destroy?.()
  }
})

const linkTo = (...written: [string, string][]) => changeLinks(ws, async () => ({
  links: [{ id: 'l', sessionId: s, boxes: written.flatMap(([file, text]) => boxesIn(file, text).map(box => box.ref)) }], result: null,
}))
const put = (file: string, text: string) => writeFileSync(join(root, 'd', file), text)

test('unlinking the last open box does not finish the chat', async () => {
  const written = '- [ ] A\n- [ ] B'
  await linkTo(['/d/a.md', written])
  writeFileSync(note(), '- [x] A\n- [ ] B')
  expect((await seen())[1]).toBe('todo')
  await unlink(boxesIn('/d/a.md', written)[1]!.ref)
  expect((await seen())[1]).toBe('todo')
  // It still hears of the box it kept
  await sm.setSessionStatus(s, 'done')
  writeFileSync(note(), '- [ ] A\n- [ ] B')
  expect((await seen())[1]).toBe('todo')
})

test('unlinking a box that is ticked leaves the open one to finish the chat', async () => {
  const written = '- [ ] A\n- [ ] B'
  await linkTo(['/d/a.md', written])
  writeFileSync(note(), '- [x] A\n- [ ] B')
  await unlink(boxesIn('/d/a.md', written)[0]!.ref)
  expect((await seen())[1]).toBe('todo')
  writeFileSync(note(), '- [x] A\n- [x] B')
  expect((await seen())[1]).toBe('done')
})

test('the same words, ticked long ago in another note, do not finish the chat', async () => {
  put('b.md', '- [x] A')
  await listed()
  writeFileSync(note(), 'nothing')
  expect((await seen())[1]).toBe('todo')
})

/** For when the note is gone */
const statusSeen = async () => { await listed(); await settle(); return status() }

test('a box that went to another note, or to the week of its day, still finishes the chat', async () => {
  rmSync(note())
  put('b.md', '- [ ] A')
  expect(await statusSeen()).toBe('todo')
  put('b.md', '- [x] A')
  expect(await statusSeen()).toBe('done')
  await sm.setSessionStatus(s, 'todo')
  rmSync(join(root, 'd/b.md'))
  await linkTo(['/d/2026-12-24.md', '- [ ] Day'])
  put('2026-W52.md', '- [x] Day')
  expect(await statusSeen()).toBe('done')
})

test('a box with a key finishes the chat wherever it is', async () => {
  const marked = 'A <!-- mission:one -->'
  await linkTo(['/d/a.md', `- [ ] ${marked}`])
  rmSync(note())
  put('b.md', `- [x] ${marked}`)
  expect(await statusSeen()).toBe('done')
})

test('the words of a task that is done are a new task in another note', async () => {
  await sm.setSessionStatus(s, 'done')
  await until(isTicked)
  writeFileSync(note(), 'nothing')
  put('b.md', '- [ ] A')
  const [task] = (await listed()).notes[0]!.tasks
  expect(task!.sessionId).toBeUndefined()
  seed(`${s}-new`)
  await link(`${s}-new`, [task!.ref])
  expect((await listed()).notes[0]!.tasks[0]!.sessionId).toBe(`${s}-new`)
  expect(status()).toBe('done')
})

test('a done card stays done in another column that means done, and when its column is removed', async () => {
  await Promise.all([sm.setKanbanColumn(s, 'done', true), sm.setSessionStatus(s, 'done')])
  await until(isTicked)
  await Promise.all([sm.setKanbanColumn(s, 'archive', true), sm.setSessionStatus(s, 'done')])
  await settle()
  expect([status(), column()]).toEqual(['done', 'archive'])
  await sm.setKanbanColumn(s, 'done', true)
  await sm.setKanbanColumn(s, 'todo', true)
  expect(await seen()).toEqual(['- [x] A', 'done'])
})

test('the board tells the server when the status is not to change', async () => {
  const handlers = new Map<string, (...args: any[]) => unknown>()
  registerSessionsHandlers({ handle: (channel: string, handler: () => unknown) => handlers.set(channel, handler) } as never, { sessionManager: sm, platform: { logger: console } } as never)
  const command = (request: object) => handlers.get(RPC_CHANNELS.sessions.COMMAND)!({}, s, request)
  await sm.setSessionStatus(s, 'done')
  await command({ type: 'setKanbanColumn', column: 'done' })
  await command({ type: 'setKanbanColumn', column: 'archive', keepStatus: true })
  await settle()
  expect(status()).toBe('done')
  await command({ type: 'setKanbanColumn', column: 'done' })
  await command({ type: 'setKanbanColumn', column: 'archive' })
  await until(() => status() === 'todo')
})

test('a status of the user that stands for done is not replaced when the box is ticked', async () => {
  const config = loadStatusConfig(ws)
  config.statuses.push({ ...config.statuses.find(({ id }) => id === 'done')!, id: 'shipped', label: 'Shipped', isFixed: false, isDefault: false })
  saveStatusConfig(ws, config)
  await sm.setSessionStatus(s, 'shipped')
  writeFileSync(note(), '- [x] A')
  expect(await seen()).toEqual(['- [x] A', 'shipped'])
})
