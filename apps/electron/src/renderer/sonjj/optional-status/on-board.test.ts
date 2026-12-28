import { describe, expect, it } from 'bun:test'
import { isOnBoard } from './on-board'

describe('isOnBoard', () => {
  it('leaves a plain chat off the board', () => {
    expect(isOnBoard({})).toBe(false)
    expect(isOnBoard({ sessionStatus: '' })).toBe(false)
  })

  it('keeps chats with a status, dragged cards and tasks', () => {
    expect(isOnBoard({ sessionStatus: 'todo' })).toBe(true)
    expect(isOnBoard({ kanbanColumn: 'done' })).toBe(true)
    expect(isOnBoard({ taskSlug: 'ship-it' })).toBe(true)
  })
})
