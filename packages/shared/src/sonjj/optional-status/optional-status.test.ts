import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createSession, listCompletedSessions, listInboxSessions, listSessions } from '../../sessions/storage.ts'

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'optional-status-')) })
afterEach(() => rmSync(root, { recursive: true, force: true }))

const statusOf = (id: string) => listSessions(root).find(s => s.id === id)?.sessionStatus

describe('a session without a status', () => {
  it('has none when it is read back, and counts as open', async () => {
    const { id } = await createSession(root)
    expect(statusOf(id)).toBeUndefined()
    expect(listInboxSessions(root).map(s => s.id)).toEqual([id])
    expect(listCompletedSessions(root)).toEqual([])
  })

  it('leaves the status of others alone', async () => {
    const todo = await createSession(root, { sessionStatus: 'todo' })
    const gone = await createSession(root, { sessionStatus: 'deleted-status' })
    expect(statusOf(todo.id)).toBe('todo')
    expect(statusOf(gone.id)).toBe('todo')
  })
})
