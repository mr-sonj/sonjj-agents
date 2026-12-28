import { expect, test } from 'bun:test'
import type { SessionMeta } from '@/atoms/sessions'
import { textToFill } from './missed-draft'

const meta = (change: Partial<SessionMeta> = {}): SessionMeta => ({ id: 's', workspaceId: 'w', name: 'A task', messageCount: 0, ...change })
const saved = { text: 'Do this' }

test('the message of a chat made elsewhere is filled in', () => {
  expect(textToFill(saved, '', meta())).toBe('Do this')
})

test('never over what is typed, nor what was sent already', () => {
  expect(textToFill(saved, 'mine', meta())).toBeNull()
  for (const started of [{ messageCount: 1 }, { isProcessing: true }, { lastMessageRole: 'user' }, { lastFinalMessageId: 'm' }] as const) {
    expect(textToFill(saved, '', meta(started))).toBeNull()
  }
  expect(textToFill(saved, '', undefined)).toBeNull()
})

test('nothing to fill in, or files that would be lost', () => {
  expect(textToFill(null, '', meta())).toBeNull()
  expect(textToFill({ ...saved, attachments: [{ path: '/a.png', name: 'a.png' }] }, '', meta())).toBeNull()
})
