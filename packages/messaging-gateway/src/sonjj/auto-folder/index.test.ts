import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ISessionManager } from '@craft-agent/server-core/handlers'
import { BindingStore } from '../../binding-store'
import { Commands } from '../../commands'
import { Renderer } from '../../renderer'
import { DEFAULT_BINDING_CONFIG, type ChannelBinding, type IncomingMessage, type PlatformAdapter, type ResponseMode } from '../../types'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'messaging-auto-folder-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

function fakeAdapter() {
  const sendText = mock(async (channelId: string, _text: string, _opts?: { threadId?: number }) => ({ platform: 'telegram' as const, channelId, messageId: '1' }))
  return { sendText, adapter: { platform: 'telegram', capabilities: { messageEditing: true }, sendText } as unknown as PlatformAdapter }
}

describe('/new', () => {
  it('creates the session as a client does, so it starts at the root and is still announced', async () => {
    const createSession = mock(async (..._args: unknown[]) => ({ id: 's1', name: 'Taxes' }))
    const sessions = { createSession, getSessions: () => [] } as unknown as ISessionManager
    const commands = new Commands(sessions, new BindingStore(dir), 'ws1')
    const message = { platform: 'telegram', channelId: 'c1', messageId: 'm1', senderId: 'u1', text: '/new Taxes', timestamp: 1, raw: {} } as IncomingMessage
    await commands.handle(fakeAdapter().adapter, message)
    expect(createSession.mock.calls).toEqual([['ws1', { name: 'Taxes' }, { fromClient: true }]])
  })
})

describe('the folder a chat was moved to', () => {
  function binding(responseMode: ResponseMode): ChannelBinding {
    return {
      id: 'b1', workspaceId: 'ws1', sessionId: 's1', platform: 'telegram', channelId: 'c1', threadId: 7, enabled: true, createdAt: 1,
      config: { ...DEFAULT_BINDING_CONFIG, responseMode },
    }
  }
  const moved = { type: 'working_directory_changed', sessionId: 's1', workingDirectory: '/home/me/notes/projects/garden' }

  for (const mode of ['streaming', 'progress', 'final_only'] as const) {
    it(`is sent to the chat's thread in ${mode} mode`, async () => {
      const { adapter, sendText } = fakeAdapter()
      await new Renderer().handle({ ...moved, autoFolder: 'projects/garden' }, binding(mode), adapter)
      expect(sendText.mock.calls).toEqual([['c1', '📁 projects/garden', { threadId: 7 }]])
    })
  }

  it('is not sent when the user picked the folder in the app', async () => {
    const { adapter, sendText } = fakeAdapter()
    await new Renderer().handle(moved, binding('progress'), adapter)
    expect(sendText).not.toHaveBeenCalled()
  })
})
