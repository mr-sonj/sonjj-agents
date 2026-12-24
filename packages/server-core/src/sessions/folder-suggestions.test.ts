import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { saveSession } from '../../../shared/src/sessions/storage.ts'
import * as cwdRouter from '../decisions/cwd-router.ts'
import * as decisionPoint from '../decisions/decision-point.ts'
import * as corrections from '../decisions/folder-corrections.ts'
import { SessionManager, createManagedSession } from './SessionManager.ts'

// Folder suggestions for a message still being written: the same router as on send, whose answer the
// first message reuses, and nothing about the session changes until then.
describe('folder suggestions', () => {
  let wsRoot: string
  let projectRoot: string
  let sm: SessionManager
  let events: Array<{ type: string; [key: string]: unknown }>
  let agentCreatedIn: Array<{ workingDirectory?: string; sdkCwd?: string }>
  let configBefore: string

  function writeConfig({ enabled = true, root = true, suggest }: { enabled?: boolean; root?: boolean; suggest?: boolean } = {}) {
    writeFileSync(join(wsRoot, 'config.json'), JSON.stringify({
      id: 'ws-test', name: 'Test', slug: 'test', defaults: root ? { workingDirectory: projectRoot } : {},
      ...(enabled ? { autoWorkingDirectory: true } : {}),
      ...(suggest === undefined ? {} : { autoWorkingDirectorySuggest: suggest }),
    }))
  }

  /** A folder the router can pick: one holding an AGENTS.md (here with a description). */
  function project(rel: string, description: string) {
    write(`${rel}/AGENTS.md`, `---\ndescription: ${description}\n---\n# ${rel}\n`)
  }

  /** A throwaway agent for the small model, answering `reply`. */
  function smallModel(reply: () => Promise<string | null>, auth: { authInjected: boolean; authWarning?: string } = { authInjected: true }) {
    const agent = { postInit: mock(async () => auth), runMiniCompletion: mock((_prompt: string) => reply()), destroy: mock(() => {}) }
    const create = mock((_workspace: unknown, _options: { id: string; llmConnection?: string }) => agent)
    ;(sm as any).createUtilityAgent = create
    return { agent, create }
  }

  function write(rel: string, content: string) {
    const file = join(projectRoot, rel)
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, content)
  }

  beforeEach(() => {
    wsRoot = mkdtempSync(join(tmpdir(), 'sm-auto-cwd-ws-'))
    mkdirSync(join(wsRoot, 'labels'), { recursive: true })
    writeFileSync(join(wsRoot, 'labels/config.json'), JSON.stringify({
      version: 1,
      labels: [{ id: 'task', name: 'Task', children: [{ id: 'task-item-1', name: 'TASK-ship-1' }] }, { id: 'bug', name: 'Bug' }],
    }))
    projectRoot = mkdtempSync(join(tmpdir(), 'sm-auto-cwd-root-'))
    write('AGENTS.md', '# Root')
    project('projects/acme', 'storefront API')
    project('projects/garden', 'planting and watering')
    writeConfig()
    configBefore = readFileSync(join(wsRoot, 'config.json'), 'utf-8')

    sm = new SessionManager()
    events = []
    agentCreatedIn = []
    // No decision model anywhere: the feature must run without one
    ;(sm as any).decisionFeatureActive = () => false
    spyOn(decisionPoint, 'openDecisionPoint').mockResolvedValue(null)
    ;(sm as any).startPreTurnDecisions = () => null
    // Title generation runs in the background and would write after the test's cleanup
    ;(sm as any).generateTitleUnlessSmallTalk = async () => {}
    const sendEvent = (sm as any).sendEvent.bind(sm)
    ;(sm as any).sendEvent = (event: { type: string }, workspaceId?: string) => {
      events.push(event as { type: string })
      sendEvent(event, workspaceId)
    }
    const agent = {
      getModel: () => 'claude-sonnet-4-6',
      setAllSources: () => {},
      getSessionId: () => 'sdk-session',
      chat: async function* () { yield { type: 'complete' } },
    }
    ;(sm as any).getOrCreateAgent = async (managed: { workingDirectory?: string; sdkCwd?: string }) => {
      agentCreatedIn.push({ workingDirectory: managed.workingDirectory, sdkCwd: managed.sdkCwd })
      return agent
    }
    sm.setEventSink(() => {})
  })

  afterEach(async () => {
    mock.restore()
    // Debounced session writes must land before their folder goes
    for (const id of (sm as unknown as { sessions: Map<string, unknown> }).sessions.keys()) await sm.flushSession(id)
    rmSync(wsRoot, { recursive: true, force: true })
    rmSync(projectRoot, { recursive: true, force: true })
  })

  async function session(id: string, fields: Record<string, unknown> = {}) {
    const workspace = { id: 'ws-test', name: 'Test Workspace', rootPath: wsRoot, createdAt: Date.now() }
    const managed = createManagedSession(
      { id, name: 'auto cwd test', workingDirectory: projectRoot, sdkCwd: projectRoot, workingDirectoryOrigin: 'default', ...fields },
      workspace as never,
      { messagesLoaded: true },
    )
    ;(sm as unknown as { sessions: Map<string, unknown> }).sessions.set(id, managed)
    await saveSession({ id, workspaceRootPath: wsRoot, createdAt: 1, lastUsedAt: 1, messages: [], tokenUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, contextTokens: 0, costUsd: 0 } } as any)
    return managed
  }

  const at = (rel: string) => join(projectRoot, rel)
  const DRAFT = { text: 'plan the spring season' }

  /** The decision model on, answering with `choice`. */
  function jev(choice: string, confidence = 0.95) {
    const decide = mock(async () => ({ answers: { target: { type: 'choice', choice, confidence, probabilities: { [choice]: confidence, content: 0.1 } } } }))
    spyOn(decisionPoint, 'openDecisionPoint').mockResolvedValue(decide as never)
    return decide
  }

  it('puts the first message where the draft said, without asking again', async () => {
    const managed = await session('reuse')
    const decide = jev('projects/garden')
    const suggestions = await sm.suggestFolders(managed.id, DRAFT)
    expect(suggestions).toEqual({ mode: 'auto', root: projectRoot, auto: at('projects/garden'), likely: [at('projects/garden')], recent: [] })
    await sm.sendMessage(managed.id, DRAFT.text)
    expect(managed.workingDirectory).toBe(suggestions!.auto!)
    expect(managed.workingDirectoryOrigin).toBe('auto')
    expect(decide).toHaveBeenCalledTimes(1)
  })

  it('waits for an answer already on its way when the message is sent', async () => {
    const managed = await session('in-flight')
    let answer!: (route: cwdRouter.CwdRoute) => void
    const router = spyOn(cwdRouter, 'routeWorkingDirectory').mockReturnValue(new Promise(resolve => { answer = resolve }))
    const suggested = sm.suggestFolders(managed.id, DRAFT)
    const sent = sm.sendMessage(managed.id, DRAFT.text)
    await new Promise(resolve => setTimeout(resolve, 20))
    answer({ action: 'route', target: at('projects/garden'), to: 'projects/garden', reason: 'model', from: '(root)', via: 'jev' })
    await Promise.all([suggested, sent])
    expect(router).toHaveBeenCalledTimes(1)
    expect(managed.workingDirectory).toBe(at('projects/garden'))
  })

  it('asks again when the text changed, when nobody answered, or when the folder is gone', async () => {
    const changed = await session('changed')
    const decide = jev('projects/garden')
    await sm.suggestFolders(changed.id, DRAFT)
    await sm.sendMessage(changed.id, 'something else entirely')
    expect(decide).toHaveBeenCalledTimes(2)

    spyOn(decisionPoint, 'openDecisionPoint').mockResolvedValue(null)
    const unanswered = await session('unanswered')
    expect((await sm.suggestFolders(unanswered.id, DRAFT))!.auto).toBeNull()
    const small = smallModel(async () => 'projects/acme 95')
    await sm.sendMessage(unanswered.id, DRAFT.text)
    expect(small.agent.runMiniCompletion).toHaveBeenCalledTimes(1)
    expect(unanswered.workingDirectory).toBe(at('projects/acme'))

    const gone = await session('gone')
    const router = spyOn(cwdRouter, 'routeWorkingDirectory').mockResolvedValue({ action: 'route', target: at('projects/deleted'), to: 'projects/deleted', reason: 'model', from: '(root)', via: 'jev' })
    await sm.suggestFolders(gone.id, DRAFT)
    router.mockResolvedValue({ action: 'stay', reason: 'model', rule: 'stay_or_unclear', from: '(root)' })
    await sm.sendMessage(gone.id, DRAFT.text)
    expect(router).toHaveBeenCalledTimes(2)
    expect(gone.workingDirectory).toBe(projectRoot)
  })

  it('changes nothing by suggesting', async () => {
    const managed = await session('read-only')
    jev('projects/garden')
    await sm.suggestFolders(managed.id, DRAFT)
    expect(managed.workingDirectory).toBe(projectRoot)
    expect(managed.workingDirectoryOrigin).toBe('default')
    expect(managed.messages).toEqual([])
    expect(events).toEqual([])
    expect(readFileSync(join(wsRoot, 'config.json'), 'utf-8')).toBe(configBefore)
  })

  it('never calls the small model for a draft', async () => {
    const managed = await session('no-small-model')
    const small = smallModel(async () => 'projects/acme 95')
    expect(await sm.suggestFolders(managed.id, DRAFT)).toMatchObject({ auto: null, likely: [] })
    expect(small.create).not.toHaveBeenCalled()
  })

  it('leaves the folder the user picked alone', async () => {
    const managed = await session('picked')
    const decide = jev('projects/garden')
    await sm.suggestFolders(managed.id, DRAFT)
    sm.updateWorkingDirectory(managed.id, at('projects/acme'))
    expect(await sm.suggestFolders(managed.id, DRAFT)).toMatchObject({ mode: 'picked', auto: null })
    await sm.sendMessage(managed.id, DRAFT.text)
    expect(managed.workingDirectory).toBe(at('projects/acme'))
    expect(decide).toHaveBeenCalledTimes(1)
  })

  it('answers with the pick made while the model was asked', async () => {
    const managed = await session('picked-meanwhile')
    spyOn(cwdRouter, 'routeWorkingDirectory').mockImplementation(async () => {
      sm.updateWorkingDirectory(managed.id, at('projects/acme'))
      return { action: 'route', target: at('projects/garden'), to: 'projects/garden', reason: 'model', from: '(root)' }
    })
    expect(await sm.suggestFolders(managed.id, DRAFT)).toMatchObject({ mode: 'picked', auto: null })
  })

  it('keeps the chat at a root the user picked, and hands it back on reset', async () => {
    const managed = await session('root')
    const decide = jev('projects/garden')
    // The chat is at the root already: the pick must count all the same
    sm.updateWorkingDirectory(managed.id, projectRoot)
    expect(managed.workingDirectoryOrigin).toBe('user')
    expect((await sm.suggestFolders(managed.id, DRAFT))!.mode).toBe('picked')
    sm.updateWorkingDirectory(managed.id, '')
    expect(managed.workingDirectoryOrigin).toBe('default')
    expect((await sm.suggestFolders(managed.id, DRAFT))!.mode).toBe('auto')
    sm.updateWorkingDirectory(managed.id, projectRoot)
    await sm.sendMessage(managed.id, DRAFT.text)
    expect(managed.workingDirectory).toBe(projectRoot)
    expect(decide).toHaveBeenCalledTimes(1)
  })

  it('asks no model for one word or with the switch off; a path still decides', async () => {
    const managed = await session('no-model')
    const decide = jev('projects/garden')
    expect((await sm.suggestFolders(managed.id, { text: ' garden ' }))!.auto).toBeNull()
    expect((await sm.suggestFolders(managed.id, { text: '' }))!.auto).toBeNull()
    writeConfig({ suggest: false })
    expect((await sm.suggestFolders(managed.id, DRAFT))!.auto).toBeNull()
    expect((await sm.suggestFolders(managed.id, { text: `fix ${at('projects/acme/x.md')}` }))!.auto).toBe(at('projects/acme'))
    expect(decide).not.toHaveBeenCalled()
  })

  it('shows the root when the model is not sure, with the folders it considered', async () => {
    const managed = await session('unsure')
    jev('projects/garden', 0.4)
    expect(await sm.suggestFolders(managed.id, DRAFT)).toMatchObject({ auto: projectRoot, likely: [at('projects/garden')] })
  })

  it('does not ask for a slash command', async () => {
    const managed = await session('slash')
    const router = spyOn(cwdRouter, 'routeWorkingDirectory')
    expect(await sm.suggestFolders(managed.id, { text: '/compact the garden plan' })).toMatchObject({ mode: 'auto', auto: null })
    expect(router).not.toHaveBeenCalled()
  })

  it('offers the folders of the latest main chats and tells the router about them', async () => {
    const chat = (id: string, rel: string, lastMessageAt: number, fields: Record<string, unknown> = {}) =>
      session(id, { name: id, workingDirectory: at(rel), messageCount: 2, lastMessageAt, ...fields })
    await chat('older', 'projects/acme', 1)
    await chat('newer', 'projects/garden', 2)
    await chat('nightly', 'projects/acme', 3, { triggeredBy: { automationName: 'nightly' } })
    const managed = await session('with-history')
    const router = spyOn(cwdRouter, 'routeWorkingDirectory').mockResolvedValue(null)
    expect((await sm.suggestFolders(managed.id, DRAFT))!.recent).toEqual([at('projects/garden'), at('projects/acme')])
    expect(router.mock.calls[0]![0]).toMatchObject({ draft: true, models: 'decision' })
    expect(router.mock.calls[0]![0].recentChats!.map(c => [c.title, c.folder])).toEqual([['newer', 'projects/garden'], ['older', 'projects/acme']])
  })

  const none: Array<[string, Record<string, unknown>]> = [
    ['a chat with messages', { messageCount: 1 }],
    ['a task', { taskSlug: 'ship-it' }],
    ['a kanban tile', { labels: ['task-item-1'] }],
    ['an automation', { triggeredBy: { automationName: 'nightly' } }],
    ['a hidden session', { hidden: true }],
    ['a child session', { parentSessionId: 'x' }],
    ['a branch', { branchFromMessageId: 'm' }],
    ['a folder named by the caller', { workingDirectoryOrigin: 'explicit' }],
  ]
  for (const [kind, fields] of none) {
    it(`gives nothing for ${kind}`, async () => {
      const managed = await session('none', fields)
      expect(await sm.suggestFolders(managed.id, DRAFT)).toBeNull()
    })
  }

  it('gives nothing while auto working directory is off, has no root, or the session is unknown', async () => {
    const managed = await session('off')
    writeConfig({ enabled: false })
    expect(await sm.suggestFolders(managed.id, DRAFT)).toBeNull()
    writeConfig({ root: false })
    expect(await sm.suggestFolders(managed.id, DRAFT)).toBeNull()
    expect(await sm.suggestFolders('missing', DRAFT)).toBeNull()
  })

  it('still offers recent folders when the router fails', async () => {
    const managed = await session('fails')
    spyOn(cwdRouter, 'routeWorkingDirectory').mockRejectedValue(new Error('disk'))
    expect(await sm.suggestFolders(managed.id, DRAFT)).toMatchObject({ mode: 'auto', auto: null, likely: [] })
  })

  it('logs a pick against the folder the draft showed, not a reset', async () => {
    const log = spyOn(corrections, 'appendFolderCorrection').mockResolvedValue()
    const managed = await session('correct')
    jev('projects/garden')
    await sm.suggestFolders(managed.id, DRAFT)
    sm.updateWorkingDirectory(managed.id, '')
    expect(log).not.toHaveBeenCalled()
    await sm.suggestFolders(managed.id, DRAFT)
    sm.updateWorkingDirectory(managed.id, at('projects/acme'))
    expect(log).toHaveBeenCalledTimes(1)
    expect(log.mock.calls[0]![0]).toMatchObject({ stage: 'draft', auto: 'projects/garden', user: 'projects/acme', userMessages: 0 })
    expect(JSON.stringify(log.mock.calls)).not.toContain('spring')
  })
})
