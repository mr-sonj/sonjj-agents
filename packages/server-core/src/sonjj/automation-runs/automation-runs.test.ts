import { afterEach, beforeEach, expect, it, mock, spyOn } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { getSessionFilePath, loadSession, writeSessionJsonl, type StoredSession } from '@craft-agent/shared/sessions'
import * as backendFactory from '../../../../shared/src/agent/backend/factory.ts'
import { registerSessionsHandlers } from '../../handlers/rpc/sessions.ts'
import { SessionManager, createManagedSession, setSessionPlatform } from '../../sessions/SessionManager.ts'
import { turnFailed, withRunState } from './run-state.ts'

let root: string
let sm: SessionManager
let sent: any[]
const inner = () => sm as any
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'automation-runs-'))
  sm = new SessionManager()
  sent = []
  sm.setEventSink((_channel, _target, event) => { sent.push(event) })
  inner().decisionFeatureActive = () => false
})
afterEach(() => {
  mock.restore()
  rmSync(root, { recursive: true, force: true })
})

const RUN = { automationId: 'm1', automationName: 'Report' }
function seed(id: string, fields: Partial<StoredSession> = {}, workspaceId = 'ws') {
  const file = getSessionFilePath(root, id)
  mkdirSync(dirname(file), { recursive: true })
  writeSessionJsonl(file, { id, workspaceRootPath: root, createdAt: 1, lastUsedAt: 1, messages: [], ...fields } as unknown as StoredSession)
  const workspace = { id: workspaceId, name: workspaceId, rootPath: root, createdAt: 1 } as never
  const managed = createManagedSession({ id, createdAt: 1, ...fields } as never, workspace, { messagesLoaded: true }) as any
  inner().sessions.set(id, managed)
  return managed
}
const origin = (id: string) => inner().sessions.get(id).triggeredBy
/** What the badge counts, without the workspaces of this computer. */
const unread = () => sm.getUnreadSummary().byWorkspace.ws ?? 0

it('calls a turn failed when it threw or ended on an error', () => {
  const said = (...roles: string[]) => roles.map(role => ({ role }))
  expect(turnFailed('error', said('user'))).toBe(true)
  expect(turnFailed('complete', said('user', 'error'))).toBe(true)
  expect(turnFailed('complete', said('user', 'error', 'info'))).toBe(true)
  expect(turnFailed('complete', said('user', 'error', 'assistant'))).toBe(false)
  expect(turnFailed('interrupted', said('user', 'error'))).toBe(false)
  expect(turnFailed('timeout', said('user', 'error'))).toBe(false)
})

it('leaves the origin as it is when nothing changes, and drops what is off', () => {
  expect(withRunState(RUN, { failed: false })).toBe(RUN)
  expect(withRunState({ ...RUN, failed: true }, { failed: false })).toEqual(RUN)
})

it('marks a failed run before clients hear that it ended', async () => {
  seed('a', { triggeredBy: RUN }).isProcessing = true
  await inner().onProcessingStopped('a', 'error')
  const marked = sent.findIndex(e => e.type === 'session_metadata_changed' && e.changes.triggeredBy?.failed)
  expect(marked).toBeGreaterThanOrEqual(0)
  expect(marked).toBeLessThan(sent.findIndex(e => e.type === 'complete'))
  await inner().flushSession('a')
  expect(loadSession(root, 'a')?.triggeredBy).toEqual({ ...RUN, failed: true })
})

it('does not mark a chat of the user', async () => {
  seed('mine').isProcessing = true
  await inner().onProcessingStopped('mine', 'error')
  expect(sent.filter(e => e.type === 'session_metadata_changed')).toEqual([])
})

it('marks the run that was opened last too: nobody may be looking at it any more', async () => {
  seed('a', { triggeredBy: RUN }).isProcessing = true
  sm.setActiveViewingSession('a', 'ws')
  await inner().onProcessingStopped('a', 'error')
  expect(origin('a').failed).toBe(true)
})

it('does not call an expired sign-in failed while it is renewed and the message sent again', async () => {
  const managed = seed('a', { name: 'Report', triggeredBy: RUN } as never)
  inner().startPreTurnDecisions = async () => ({ thinkingOverride: null, suggestionHint: null })
  spyOn(backendFactory, 'resolveSessionConnection').mockReturnValue({ providerType: 'anthropic', midStreamBehavior: 'queue' } as never)
  let turns = 0
  inner().getOrCreateAgent = async () => ({
    getModel: () => 'claude-sonnet-4-6',
    setAllSources: () => {},
    getSessionId: () => 'sdk-session',
    chat: async function* () {
      if (++turns === 1) yield { type: 'typed_error', error: { code: 'expired_oauth_token', title: 'Expired', message: 'Expired', actions: [], canRetry: true } }
      else yield { type: 'text_complete', text: 'Here it is' }
      yield { type: 'complete' }
    },
  })
  await sm.sendMessage('a', 'write it')
  for (let i = 0; i < 400 && !(turns === 2 && !managed.isProcessing); i++) await new Promise(resolve => setTimeout(resolve, 5))
  expect(turns).toBe(2)
  expect(sent.filter(e => e.type === 'session_metadata_changed' && e.changes.triggeredBy?.failed)).toEqual([])
})

it('does not bring back a run that was deleted while it ran', async () => {
  const managed = seed('a', { triggeredBy: RUN })
  inner().sessions.delete('a')
  rmSync(dirname(getSessionFilePath(root, 'a')), { recursive: true })
  inner().markRunFailed(managed)
  await inner().flushSession('a')
  expect(sent).toEqual([])
  expect(existsSync(getSessionFilePath(root, 'a'))).toBe(false)
})

it('forgets the failure once the run is opened', () => {
  seed('a', { triggeredBy: { ...RUN, failed: true } })
  sm.setActiveViewingSession('a', 'ws')
  expect(origin('a')).toEqual(RUN)
})

it('has forgotten the failure after a restart too', async () => {
  const failed = { triggeredBy: { ...RUN, failed: true }, hasUnread: true }
  seed('a', failed)
  await sm.markSessionRead('a')
  seed('b', failed)
  await sm.markAllSessionsRead('ws')
  for (const id of ['a', 'b']) {
    await inner().flushSession(id)
    const stored = loadSession(root, id)
    expect([stored?.triggeredBy, stored?.hasUnread]).toEqual([RUN, false])
  }
})

it('adopts the run at the root', () => {
  seed('a', { triggeredBy: RUN })
  seed('child', { parentSessionId: 'a', triggeredBy: RUN })
  sm.adoptRun('child')
  expect(origin('a')).toEqual({ ...RUN, adopted: true })
  expect(origin('child')).toEqual(RUN)
})

it('adopts on a typed message, not on an approved plan', async () => {
  const handlers = new Map<string, (...args: any[]) => any>()
  const calls: unknown[][] = []
  registerSessionsHandlers({ handle: (channel: string, handler: any) => handlers.set(channel, handler) } as never, {
    platform: { logger: console },
    sessionManager: {
      adoptRun: (id: string) => calls.push(['adopt', id]),
      sendMessage: async (...args: any[]) => { calls.push(['send', args[4]]); args[7]('m') },
    },
  } as never)
  const send = (options?: object) => handlers.get(RPC_CHANNELS.sessions.SEND_MESSAGE)!({ clientId: 'c' }, 'a', 'hi', undefined, undefined, options)
  await send({ skillSlugs: ['x'] })
  await send({ notAReply: true, skillSlugs: ['x'] })
  await send()
  expect(calls).toEqual([['adopt', 'a'], ['send', { skillSlugs: ['x'] }], ['send', { skillSlugs: ['x'] }], ['adopt', 'a'], ['send', undefined]])
})

/** The session's real agent, with its callbacks wired by the session manager. */
async function withAgent(managed: any, use: (agent: any) => unknown) {
  setSessionPlatform({ appRootPath: join(import.meta.dir, '../../../../..'), resourcesPath: root, isPackaged: false, logger: console } as never)
  const agent = await inner().getOrCreateAgent(managed)
  try {
    await use(agent)
  } finally {
    managed.agent = null
    agent.destroy?.()
  }
}

it('needs a look when a source asks to sign in', async () => {
  const managed = seed('a', { triggeredBy: RUN })
  await withAgent(managed, agent => {
    agent.interruptForHandoff = () => {}
    managed.isProcessing = true
    agent.onAuthRequest({ requestId: 'r', type: 'credential', sourceSlug: 'x', sourceName: 'X', sessionId: 'a', mode: 'bearer' })
  })
  expect(origin('a').failed).toBe(true)
})

it('does not count quiet runs as unread, and a failed one once', () => {
  seed('mine', { hasUnread: true })
  seed('good', { triggeredBy: RUN, hasUnread: true })
  expect(unread()).toBe(1)
  seed('bad', { triggeredBy: { ...RUN, failed: true }, hasUnread: true })
  expect(unread()).toBe(2)
})

it('hands out the requests that wait, until they are answered, and counts the run meanwhile', async () => {
  const managed = seed('a', { triggeredBy: RUN })
  seed('other', {}, 'ws2')
  await withAgent(managed, agent => {
    agent.respondToPermission = () => {}
    agent.onPermissionRequest({ requestId: 'r1', toolName: 'Bash', command: 'ls', description: 'List', type: 'bash' })
    expect(sm.getPendingPermissions('ws')).toEqual([{ requestId: 'r1', toolName: 'Bash', command: 'ls', description: 'List', type: 'bash', sessionId: 'a' }])
    expect(sm.getPendingPermissions('ws2')).toEqual([])
    expect(unread()).toBe(1)
    sm.respondToPermission('a', 'r1', true, false)
    expect(sm.getPendingPermissions('ws')).toEqual([])
    expect(unread()).toBe(0)
  })
})

it('withdraws the requests of a turn that ended, but not while an agent in the background may still wait', async () => {
  const managed = seed('a', { triggeredBy: RUN })
  const ask = async (agent: any) => {
    managed.isProcessing = true
    agent.onPermissionRequest({ requestId: 'r1', toolName: 'Bash', command: 'ls', description: 'List', type: 'bash' })
    await inner().onProcessingStopped('a', 'interrupted')
    return sm.getPendingPermissions('ws').length
  }
  await withAgent(managed, async agent => {
    expect(await ask(agent)).toBe(0)
    expect(sent.filter(e => e.type === 'permission_resolved').map(e => e.requestId)).toEqual(['r1'])
    expect(unread()).toBe(0)
    inner().keepBackgroundTasksAlive = true
    managed.backgroundTaskRegistry.set('t', { status: 'running', kind: 'agent', startTime: 1 })
    expect(await ask(agent)).toBe(1)
  })
})

it('marks only the chosen chats as read', async () => {
  const left = async (which?: 'chats' | 'runs') => {
    seed('mine', { hasUnread: true })
    seed('good', { triggeredBy: RUN, hasUnread: true })
    seed('bad', { triggeredBy: { ...RUN, failed: true } })
    await sm.markAllSessionsRead('ws', which)
    return [...inner().sessions.values()].filter((m: any) => m.hasUnread || m.triggeredBy?.failed).map((m: any) => m.id)
  }
  expect(await left('chats')).toEqual(['good'])
  expect(await left('runs')).toEqual(['mine'])
  expect(await left()).toEqual([])
})
