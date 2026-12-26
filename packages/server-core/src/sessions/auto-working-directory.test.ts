import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSession as createStoredSession, listSessions, loadSession, saveSession } from '../../../shared/src/sessions/storage.ts'
import * as sharedConfig from '@craft-agent/shared/config'
import * as sharedSkills from '@craft-agent/shared/skills'
import * as cwdRouter from '../decisions/cwd-router.ts'
import * as decisionPoint from '../decisions/decision-point.ts'
import * as corrections from '../decisions/folder-corrections.ts'
import { SessionManager, createManagedSession } from './SessionManager.ts'

// Auto working directory (workspace switch `autoWorkingDirectory`): the first message of a session
// still in the workspace's default folder may move it to the project it is about, before the agent
// exists. It needs no decision model: without one the connection's small model picks.
describe('auto working directory', () => {
  let wsRoot: string
  let projectRoot: string
  let sm: SessionManager
  let events: Array<{ type: string; [key: string]: unknown }>
  let agentCreatedIn: Array<{ workingDirectory?: string; sdkCwd?: string }>
  let configBefore: string

  function writeConfig({ enabled = true, root = true }: { enabled?: boolean; root?: boolean } = {}) {
    writeFileSync(join(wsRoot, 'config.json'), JSON.stringify({
      id: 'ws-test', name: 'Test', slug: 'test', defaults: root ? { workingDirectory: projectRoot } : {},
      ...(enabled ? { autoWorkingDirectory: true } : {}),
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

  it('moves the first message to the folder it names, before the agent is created', async () => {
    const managed = await session('route')
    // A name is only a hint: the small model still picks
    smallModel(async () => 'projects/garden')
    await sm.sendMessage(managed.id, 'plan the garden for spring')
    const garden = join(projectRoot, 'projects/garden')
    expect(managed.workingDirectory).toBe(garden)
    expect(managed.sdkCwd).toBe(garden)
    expect(managed.workingDirectoryOrigin).toBe('auto')
    expect(agentCreatedIn).toEqual([{ workingDirectory: garden, sdkCwd: garden }])
    expect(events.find(e => e.type === 'working_directory_changed')).toMatchObject({ sessionId: 'route', workingDirectory: garden, autoFolder: 'projects/garden' })
    expect(events.find(e => e.type === 'info')).toMatchObject({ message: 'Auto working directory: (root) → projects/garden (name)' })
    expect(managed.messages[1]).toMatchObject({ role: 'info', content: 'Auto working directory: (root) → projects/garden (name)' })
    // Never kept as the folder for the next sessions
    expect(readFileSync(join(wsRoot, 'config.json'), 'utf-8')).toBe(configBefore)

    // Persisted with the session, and read back from the header
    await sm.flushSession(managed.id)
    expect(loadSession(wsRoot, managed.id)).toMatchObject({ workingDirectory: garden, sdkCwd: garden, workingDirectoryOrigin: 'auto' })
    expect(listSessions(wsRoot).find(s => s.id === managed.id)?.workingDirectoryOrigin).toBe('auto')
  })

  describe('corrections: the user moves a chat the router placed', () => {
    const at = (rel: string) => join(projectRoot, rel)
    const logged = () => spyOn(corrections, 'appendFolderCorrection').mockResolvedValue()

    it('logs the first move only, with folders and no message', async () => {
      const log = logged()
      const managed = await session('fix-route')
      smallModel(async () => 'projects/garden 90')
      await sm.sendMessage(managed.id, 'plan the shop for spring')
      sm.updateWorkingDirectory(managed.id, at('projects/garden'))
      expect(log).not.toHaveBeenCalled()
      sm.updateWorkingDirectory(managed.id, at('projects/acme'))
      sm.updateWorkingDirectory(managed.id, projectRoot)
      expect(log).toHaveBeenCalledTimes(1)
      expect(log.mock.calls[0]![0]).toMatchObject({ sessionId: 'fix-route', auto: 'projects/garden', user: 'projects/acme', userMessages: 1, via: 'mini_model', confidence: 0.9 })
      expect(JSON.stringify(log.mock.calls)).not.toContain('spring')
    })

    it('logs a chat left at the root, and one the user moves back to it', async () => {
      const log = logged()
      const left = await session('fix-stay')
      smallModel(async () => 'projects/acme 40')
      await sm.sendMessage(left.id, 'something vague')
      sm.updateWorkingDirectory(left.id, at('projects/acme'))
      const moved = await session('fix-back')
      smallModel(async () => 'projects/acme 95')
      await sm.sendMessage(moved.id, 'something vague')
      sm.updateWorkingDirectory(moved.id, projectRoot)
      expect(log.mock.calls.map(([c]) => [c.auto, c.user, c.rule])).toEqual([['(root)', 'projects/acme', 'low_confidence'], ['projects/acme', '(root)', undefined]])
    })

    it('logs nothing for a chat the router never placed', async () => {
      const log = logged()
      const managed = await session('fix-none')
      sm.updateWorkingDirectory(managed.id, at('projects/acme'))
      expect(log).not.toHaveBeenCalled()
    })

    it('appends one JSON line per correction', async () => {
      const path = join(wsRoot, 'logs/corrections.jsonl')
      const line = corrections.folderCorrection({ route: { action: 'stay', reason: 'model', from: '(root)' }, root: projectRoot, folder: projectRoot }, '/elsewhere', { id: 's', userMessages: 2 })!
      await corrections.appendFolderCorrection(line, path)
      await corrections.appendFolderCorrection(line, path)
      const lines = readFileSync(path, 'utf-8').trim().split('\n').map(text => JSON.parse(text))
      expect(lines).toHaveLength(2)
      expect(lines[0]).toMatchObject({ auto: '(root)', user: '/elsewhere', userMessages: 2 })
    })
  })

  it('keeps the folder when the router stays', async () => {
    const managed = await session('stay')
    const router = spyOn(cwdRouter, 'routeWorkingDirectory').mockResolvedValue({ action: 'stay', reason: 'model', rule: 'stay_or_unclear', from: '(root)' })
    await sm.sendMessage(managed.id, 'hi')
    expect(router).toHaveBeenCalledTimes(1)
    expect(router.mock.calls[0]![0]).toMatchObject({ root: projectRoot, workingDirectory: projectRoot, message: 'hi', sessionId: 'stay', skills: [] })
    expect(managed.workingDirectory).toBe(projectRoot)
    expect(managed.workingDirectoryOrigin).toBe('default')
    expect(events.some(e => e.type === 'working_directory_changed')).toBe(false)
  })

  it('asks on the first user message only', async () => {
    const managed = await session('second')
    const router = spyOn(cwdRouter, 'routeWorkingDirectory').mockResolvedValue(null)
    await sm.sendMessage(managed.id, 'hello there')
    await sm.sendMessage(managed.id, 'now plan the garden beds')
    expect(router).toHaveBeenCalledTimes(1)
    expect(managed.workingDirectory).toBe(projectRoot)
  })

  it('also asks for a folder remembered from an earlier session', async () => {
    const acme = join(projectRoot, 'projects/acme')
    const managed = await session('inherited', { workingDirectory: acme, sdkCwd: acme, workingDirectoryOrigin: 'inherited' })
    const router = spyOn(cwdRouter, 'routeWorkingDirectory').mockResolvedValue(null)
    await sm.sendMessage(managed.id, 'continue')
    expect(router.mock.calls[0]![0]).toMatchObject({ root: projectRoot, workingDirectory: acme })
  })

  const notAsked: Array<[string, Record<string, unknown>, string?, Record<string, unknown>?]> = [
    ['the user picked the folder', { workingDirectoryOrigin: 'user' }],
    ['the caller named the folder', { workingDirectoryOrigin: 'explicit' }],
    ['the router already moved it', { workingDirectoryOrigin: 'auto' }],
    ['the session predates the field', { workingDirectoryOrigin: undefined }],
    ['the session is hidden', { hidden: true }],
    ['the message is hidden', {}, undefined, { hidden: true }],
    ['it is a task session', { taskSlug: 'ship-it' }],
    ['it is a task run child', { taskRunId: 'run-1' }],
    ['it is a subtask', { parentSessionId: 'parent' }],
    ['an automation created it', { triggeredBy: { automationName: 'nightly' } }],
    ['it is unattended', { unattended: true }],
    ['it is a branch', { branchFromMessageId: 'm1', branchFromSdkSessionId: 'sdk-parent' }],
    // Already done: a finished mini session moves itself to done, which writes after the cleanup
    ['it is a mini agent', { systemPromptPreset: 'mini', sessionStatus: 'done' }],
    ['the message is a slash command', {}, '/compact'],
    // A kanban tile ("Create task") has no task slug, only the task's label
    ['it carries a task label', { labels: ['task-item-1'] }],
    ['it carries the Task label itself', { labels: ['task'] }],
    // Also after the user picks the root in it
    ['it belongs to a project', { projectId: 'project-1' }],
  ]
  for (const [why, fields, message, options] of notAsked) {
    it(`does not ask when ${why}`, async () => {
      const managed = await session(`skip-${why.replace(/\W+/g, '-')}`, fields)
      const router = spyOn(cwdRouter, 'routeWorkingDirectory')
      await sm.sendMessage(managed.id, message ?? 'plan the garden for spring', undefined, undefined, options as never)
      expect(router).not.toHaveBeenCalled()
    })
  }

  it('keeps the folder when no folder below the root holds an AGENTS.md', async () => {
    rmSync(join(projectRoot, 'projects/acme/AGENTS.md'))
    rmSync(join(projectRoot, 'projects/garden/AGENTS.md'))
    cwdRouter.invalidateFolderScan()
    const managed = await session('no-agents-md')
    const router = spyOn(cwdRouter, 'routeWorkingDirectory')
    await sm.sendMessage(managed.id, 'plan the garden for spring')
    expect(router).toHaveBeenCalledTimes(1)
    expect(await router.mock.results[0]!.value).toBeNull()
    expect(managed.workingDirectory).toBe(projectRoot)
  })

  it('does not ask while the workspace switch is off', async () => {
    writeConfig({ enabled: false })
    const managed = await session('switch-off')
    const router = spyOn(cwdRouter, 'routeWorkingDirectory')
    await sm.sendMessage(managed.id, 'plan the garden for spring')
    expect(router).not.toHaveBeenCalled()
    expect(managed.workingDirectory).toBe(projectRoot)
  })

  it('runs the turn in the old folder when the router throws', async () => {
    const managed = await session('throws')
    spyOn(cwdRouter, 'routeWorkingDirectory').mockRejectedValue(new Error('boom'))
    await sm.sendMessage(managed.id, 'plan the garden for spring')
    expect(agentCreatedIn).toEqual([{ workingDirectory: projectRoot, sdkCwd: projectRoot }])
    expect(managed.workingDirectory).toBe(projectRoot)
  })

  it('leaves a folder the user picked while the router ran', async () => {
    const managed = await session('picked-meanwhile')
    const acme = join(projectRoot, 'projects/acme')
    spyOn(cwdRouter, 'routeWorkingDirectory').mockImplementation(async () => {
      sm.updateWorkingDirectory(managed.id, acme)
      return { action: 'route', target: join(projectRoot, 'projects/garden'), reason: 'name', from: '(root)', to: 'projects/garden' }
    })
    await sm.sendMessage(managed.id, 'plan the garden for spring')
    expect(managed.workingDirectory).toBe(acme)
    expect(managed.workingDirectoryOrigin).toBe('user')
  })

  it('asks the small model of the session\'s connection when no folder is named', async () => {
    const managed = await session('small-model', { llmConnection: 'conn-a' })
    const { agent, create } = smallModel(async () => 'projects/acme')
    await sm.sendMessage(managed.id, 'check the storefront prices')
    const acme = join(projectRoot, 'projects/acme')
    expect(create.mock.calls[0]![1]).toMatchObject({ id: 'small-model-auto-working-directory', llmConnection: 'conn-a' })
    expect(agent.runMiniCompletion.mock.calls[0]![0]).toContain('- projects/acme: storefront API')
    expect(agent.destroy).toHaveBeenCalledTimes(1)
    expect(managed.workingDirectory).toBe(acme)
    expect(agentCreatedIn).toEqual([{ workingDirectory: acme, sdkCwd: acme }])
    expect(managed.messages[1]).toMatchObject({ role: 'info', content: 'Auto working directory: (root) → projects/acme (model)' })
  })

  it('stays when the connection has no credentials for the small model', async () => {
    const managed = await session('no-credentials')
    const { agent } = smallModel(async () => 'projects/acme', { authInjected: false, authWarning: 'no key' })
    await sm.sendMessage(managed.id, 'check the storefront prices')
    expect(agent.runMiniCompletion).not.toHaveBeenCalled()
    expect(agent.destroy).toHaveBeenCalledTimes(1)
    expect(managed.workingDirectory).toBe(projectRoot)
  })

  it('keeps a folder the user picked while the small model ran', async () => {
    const managed = await session('picked-during-small-model')
    const garden = join(projectRoot, 'projects/garden')
    smallModel(async () => {
      sm.updateWorkingDirectory(managed.id, garden)
      return 'projects/acme'
    })
    await sm.sendMessage(managed.id, 'check the storefront prices')
    expect(managed.workingDirectory).toBe(garden)
    expect(managed.workingDirectoryOrigin).toBe('user')
  })

  it('destroys the small model\'s agent as soon as the router stops waiting, and again when the call settles', async () => {
    const managed = await session('abandoned')
    let finish: (reply: string | null) => void = () => {}
    const { agent } = smallModel(() => new Promise<string | null>(resolve => { finish = resolve }))
    const controller = new AbortController()
    const asked = (sm as any).askAutoWorkingDirectoryModel(managed, 'prompt', controller.signal)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(agent.runMiniCompletion).toHaveBeenCalledTimes(1)
    expect(agent.destroy).not.toHaveBeenCalled()
    controller.abort()
    expect(agent.destroy).toHaveBeenCalledTimes(1)
    // A Pi subprocess spawned after that first destroy is stopped too
    finish('projects/acme')
    await asked
    expect(agent.destroy).toHaveBeenCalledTimes(2)
  })

  it('removes the folder a Pi utility agent leaves under its session path', async () => {
    const managed = await session('pi-folder')
    const folder = join(wsRoot, 'sessions', 'pi-folder-auto-working-directory')
    smallModel(async () => {
      mkdirSync(join(folder, '.pi-agent'), { recursive: true })
      return 'stay'
    })
    await sm.sendMessage(managed.id, 'check the storefront prices')
    expect(existsSync(folder)).toBe(false)
    expect(existsSync(join(wsRoot, 'sessions', 'pi-folder'))).toBe(true)
  })

  it('never moves a session that already has an agent', async () => {
    const managed = await session('has-agent')
    managed.sdkSessionId = 'sdk-1'
    const router = spyOn(cwdRouter, 'routeWorkingDirectory')
    await sm.sendMessage(managed.id, 'plan the garden for spring')
    expect(router).not.toHaveBeenCalled()
  })

  it('gives the agent file mentions resolved in the folder they were written in', async () => {
    const managed = await session('mention')
    const sent: string[] = []
    const agent = { getModel: () => 'claude-sonnet-4-6', setAllSources: () => {}, getSessionId: () => 'sdk-session', chat: async function* (message: string) { sent.push(message); yield { type: 'complete' } } }
    ;(sm as any).getOrCreateAgent = async () => agent
    await sm.sendMessage(managed.id, 'fix [file:projects/garden/plan.md] please')
    expect(managed.workingDirectory).toBe(join(projectRoot, 'projects/garden'))
    expect(sent[0]).toContain(`[file:${join(projectRoot, 'projects/garden/plan.md')}]`)
  })

  it('lets the first message pick again after the user resets the folder', async () => {
    const acme = join(projectRoot, 'projects/acme')
    const managed = await session('root-pick', { workingDirectory: acme, sdkCwd: acme, workingDirectoryOrigin: 'user' })
    sm.updateWorkingDirectory(managed.id, '')
    expect(managed.workingDirectoryOrigin).toBe('default')
    smallModel(async () => 'projects/garden')
    await sm.sendMessage(managed.id, 'plan the garden for spring')
    expect(managed.workingDirectory).toBe(join(projectRoot, 'projects/garden'))
  })

  it('still asks for a chat with a label that is not a task\'s', async () => {
    const managed = await session('plain-label', { labels: ['bug'] })
    const router = spyOn(cwdRouter, 'routeWorkingDirectory').mockResolvedValue(null)
    await sm.sendMessage(managed.id, 'plan the garden for spring')
    expect(router).toHaveBeenCalledTimes(1)
  })

  it('keeps the root the user picked while the small model ran', async () => {
    const managed = await session('root-picked-during-small-model')
    smallModel(async () => {
      sm.updateWorkingDirectory(managed.id, projectRoot)
      return 'projects/acme'
    })
    await sm.sendMessage(managed.id, 'check the storefront prices')
    expect(managed.workingDirectory).toBe(projectRoot)
    expect(managed.workingDirectoryOrigin).toBe('user')
  })

  it('offers the folder of the latest chat, leaving out tasks, automations, hidden sessions, subtasks and chats at the root', async () => {
    const chat = (id: string, rel: string, lastMessageAt: number, fields: Record<string, unknown> = {}) =>
      session(id, { workingDirectory: join(projectRoot, rel), sdkCwd: join(projectRoot, rel), messageCount: 2, lastMessageAt, ...fields })
    await chat('older-chat', 'projects/acme', 1)
    await chat('latest-chat', 'projects/acme/tasks/rework', 2)
    await chat('task', 'projects/garden', 3, { taskSlug: 'ship-it' })
    await chat('tile', 'projects/garden', 3, { labels: ['task-item-1'] })
    await chat('automation', 'projects/garden', 3, { triggeredBy: { automationName: 'nightly' } })
    await chat('hidden', 'projects/garden', 3, { hidden: true })
    await chat('subtask', 'projects/garden', 3, { parentSessionId: 'latest-chat' })
    await chat('empty', 'projects/garden', 3, { messageCount: 0 })
    await chat('at-root', '', 4)
    const managed = await session('routed')
    const router = spyOn(cwdRouter, 'routeWorkingDirectory').mockResolvedValue(null)
    await sm.sendMessage(managed.id, 'continue')
    expect(router.mock.calls[0]![0].lastWorkingDirectory).toBe(join(projectRoot, 'projects/acme/tasks/rework'))
  })

  it('moves a session in a remembered folder back to the root when the message picks nothing', async () => {
    const acme = join(projectRoot, 'projects/acme')
    const managed = await session('back-to-root', { workingDirectory: acme, sdkCwd: acme, workingDirectoryOrigin: 'inherited' })
    smallModel(async () => 'stay')
    await sm.sendMessage(managed.id, 'what is on today?')
    expect(managed.workingDirectory).toBe(projectRoot)
    expect(managed.sdkCwd).toBe(projectRoot)
    expect(managed.workingDirectoryOrigin).toBe('auto')
    expect(agentCreatedIn).toEqual([{ workingDirectory: projectRoot, sdkCwd: projectRoot }])
    expect(events.find(e => e.type === 'info')).toMatchObject({ message: 'Auto working directory: projects/acme → (root) (model)' })
  })

  describe('a new chat', () => {
    // Without the fork's folder memory a new session is never `inherited`:
    // the origin is forced so this runs with or without it.
    async function create(options: Record<string, unknown>, internal?: { emitCreatedEvent?: boolean; fromClient?: boolean }) {
      spyOn(sharedConfig, 'getWorkspaceByNameOrId').mockReturnValue({ id: 'ws-test', name: 'Test Workspace', rootPath: wsRoot, createdAt: 1 } as never)
      spyOn(cwdRouter, 'resolveWorkingDirectoryOrigin').mockReturnValue('inherited')
      const session = await sm.createSession('ws-test', options as never, internal)
      return (sm as unknown as { sessions: Map<string, { workingDirectory?: string; workingDirectoryOrigin?: string }> }).sessions.get(session.id)!
    }
    const client = { emitCreatedEvent: false, fromClient: true }

    it('starts at the root when a client opens a plain chat', async () => {
      const managed = await create({ labels: ['bug'] }, client)
      expect(managed.workingDirectory).toBe(projectRoot)
      expect(managed.workingDirectoryOrigin).toBe('default')
    })

    const kept: Array<[string, Record<string, unknown>, typeof client | undefined, (() => void)?]> = [
      ['no client opened it (an automation, a task, Crafty)', {}, undefined],
      ['it is a kanban tile', { applyTaskLabel: true, sessionStatus: 'todo' }, client],
      ['it carries a task\'s label', { labels: ['task-item-1'] }, client],
      ['the workspace switch is off', {}, client, () => writeConfig({ enabled: false })],
      ['the workspace has no working directory', {}, client, () => writeConfig({ root: false })],
    ]
    for (const [why, options, internal, setup] of kept) {
      it(`keeps the remembered folder when ${why}`, async () => {
        setup?.()
        expect((await create(options, internal)).workingDirectoryOrigin).toBe('inherited')
      })
    }
  })

  describe('a mentioned skill', () => {
    /** `jot`, a skill in `projects/notes/.agents/skills` that the @ menu offers at the root. */
    function jotSkill() {
      const path = join(projectRoot, 'projects/notes/.agents/skills/jot')
      write('projects/notes/.agents/skills/jot/SKILL.md', '---\nname: jot\ndescription: Jot notes\n---\nJot.')
      spyOn(sharedSkills, 'loadAllSkills').mockReturnValue([
        { slug: 'jot', path, source: 'workspace', metadata: { name: 'jot', description: 'Jot notes' }, content: 'Jot.' },
      ] as never)
      return path
    }

    it('moves the first message to the folder of the skill it mentions', async () => {
      jotSkill()
      const { create } = smallModel(async () => 'projects/acme')
      const managed = await session('skill')
      await sm.sendMessage(managed.id, '[skill:ws-test:jot] plan the garden')
      const notes = join(projectRoot, 'projects/notes')
      expect(managed.workingDirectory).toBe(notes)
      expect(managed.sdkCwd).toBe(notes)
      expect(managed.workingDirectoryOrigin).toBe('auto')
      expect(agentCreatedIn).toEqual([{ workingDirectory: notes, sdkCwd: notes }])
      expect(managed.messages[1]).toMatchObject({ role: 'info', content: 'Auto working directory: (root) → projects/notes (skill)' })
      expect(create).not.toHaveBeenCalled()
    })

    it('stays out of the skill\'s folder when another mentioned skill would not resolve there', async () => {
      const notes = join(projectRoot, 'projects/notes')
      const jot = { slug: 'jot', path: join(notes, '.agents/skills/jot'), source: 'project', metadata: { name: 'jot', description: 'Jot notes' }, content: 'Jot.' }
      const daily = { slug: 'daily', path: join(projectRoot, '.agents/skills/daily'), source: 'project', metadata: { name: 'daily', description: 'Daily' }, content: 'Daily.' }
      write('projects/notes/.agents/skills/jot/SKILL.md', '---\nname: jot\ndescription: Jot notes\n---\nJot.')
      write('.agents/skills/daily/SKILL.md', '---\nname: daily\ndescription: Daily\n---\nDaily.')
      // In the skill's folder the root's own project skills are not loaded
      spyOn(sharedSkills, 'loadAllSkills').mockImplementation(((_ws: string, folder?: string) => (folder === notes ? [jot] : [jot, daily])) as never)
      const router = spyOn(cwdRouter, 'routeWorkingDirectory')
      const managed = await session('skill-lost')
      smallModel(async () => 'projects/garden')
      await sm.sendMessage(managed.id, '[skill:ws-test:jot] [skill:ws-test:daily] plan the garden')
      expect(router.mock.calls[0]![0].skills).toEqual([])
      expect(managed.workingDirectory).toBe(join(projectRoot, 'projects/garden'))
    })

    it('moves with the real skill loader, through a linked skills folder', async () => {
      write('projects/notes/.agents/skills/jot/SKILL.md', '---\nname: jot\ndescription: Jot notes\n---\nJot.')
      mkdirSync(join(projectRoot, '.agents'), { recursive: true })
      symlinkSync(join(projectRoot, 'projects/notes/.agents/skills'), join(projectRoot, '.agents/skills'))
      const managed = await session('skill-real')
      await sm.sendMessage(managed.id, '[skill:ws-test:jot] plan the garden')
      expect(managed.workingDirectory).toBe(join(projectRoot, 'projects/notes'))
    })

    it('keeps a folder the user picked when the message mentions a skill', async () => {
      jotSkill()
      const acme = join(projectRoot, 'projects/acme')
      const managed = await session('skill-picked', { workingDirectory: acme, sdkCwd: acme, workingDirectoryOrigin: 'user' })
      const router = spyOn(cwdRouter, 'routeWorkingDirectory')
      await sm.sendMessage(managed.id, '[skill:ws-test:jot] plan the garden')
      expect(router).not.toHaveBeenCalled()
      expect(managed.workingDirectory).toBe(acme)
      expect(agentCreatedIn).toEqual([{ workingDirectory: acme, sdkCwd: acme }])
    })
  })

  it('marks a folder picked in the chat as the user\'s', async () => {
    const managed = await session('pick')
    sm.updateWorkingDirectory(managed.id, join(projectRoot, 'projects/acme'))
    expect(managed.workingDirectoryOrigin).toBe('user')
  })

  it('stores the origin a new session starts with', async () => {
    const stored = await createStoredSession(wsRoot, { workingDirectory: projectRoot, workingDirectoryOrigin: 'default' })
    expect(loadSession(wsRoot, stored.id)?.workingDirectoryOrigin).toBe('default')
    expect(listSessions(wsRoot).find(s => s.id === stored.id)?.workingDirectoryOrigin).toBe('default')
    const legacy = await createStoredSession(wsRoot, { workingDirectory: projectRoot })
    expect(listSessions(wsRoot).find(s => s.id === legacy.id)?.workingDirectoryOrigin).toBeUndefined()
  })
})
