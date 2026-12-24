import { describe, expect, it, mock } from 'bun:test'
import type { CwdRoute } from '../../decisions/cwd-router'
import { DraftRoutes, draftKey } from './index'

const to = (target: string): CwdRoute => ({ action: 'route', target, to: target, reason: 'model', from: '(root)', via: 'jev' })
const nobody: CwdRoute = { action: 'stay', reason: 'model', rule: 'no_answer', from: '(root)' }

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

describe('draftKey', () => {
  it('is the trimmed text and the attachment names in order', () => {
    expect(draftKey(' prices ', [])).toBe(draftKey('prices'))
    expect(draftKey('prices', [{ name: 'a.png' }])).not.toBe(draftKey('prices'))
    expect(draftKey('prices', [{ name: 'a' }, { name: 'b' }])).not.toBe(draftKey('prices', [{ name: 'b' }, { name: 'a' }]))
  })
})

describe('DraftRoutes', () => {
  it('asks once for the same draft', async () => {
    const drafts = new DraftRoutes()
    const route = mock(async () => to('/w/acme'))
    await drafts.ask('s', 'k', route)
    expect(await drafts.ask('s', 'k', route)).toMatchObject({ target: '/w/acme' })
    expect(route).toHaveBeenCalledTimes(1)
  })

  it('hands over a call still running, once, and only for the same draft', async () => {
    const drafts = new DraftRoutes()
    const answer = deferred<CwdRoute>()
    void drafts.ask('s', 'k', () => answer.promise)
    const taken = drafts.take('s', 'k')
    answer.resolve(to('/w/acme'))
    expect(await taken).toMatchObject({ target: '/w/acme' })
    expect(drafts.take('s', 'k')).toBeUndefined()
    await drafts.ask('s', 'k', async () => to('/w/acme'))
    expect(drafts.take('s', 'other')).toBeUndefined()
  })

  it('does not let a late answer to an older draft become the latest', async () => {
    const drafts = new DraftRoutes()
    const slow = deferred<CwdRoute>()
    const first = drafts.ask('s', 'a', () => slow.promise)
    await drafts.ask('s', 'b', async () => to('/w/b'))
    slow.resolve(to('/w/a'))
    await first
    expect(drafts.latest('s')).toMatchObject({ target: '/w/b' })
  })

  it('does not keep an answer nobody gave', async () => {
    for (const route of [async () => nobody, async () => null, async () => { throw new Error('down') }]) {
      const drafts = new DraftRoutes()
      await drafts.ask('s', 'k', route)
      expect(drafts.latest('s')).toBeUndefined()
      const again = mock(async () => to('/w/acme'))
      await drafts.ask('s', 'k', again)
      expect(again).toHaveBeenCalledTimes(1)
    }
  })

  it('forgets a dropped session, also an answer still on its way', async () => {
    const drafts = new DraftRoutes()
    const slow = deferred<CwdRoute>()
    const asked = drafts.ask('s', 'k', () => slow.promise)
    drafts.drop('s')
    slow.resolve(to('/w/acme'))
    await asked
    expect(drafts.latest('s')).toBeUndefined()
    expect(drafts.take('s', 'k')).toBeUndefined()
  })
})

it('a message without attachments is the same draft, though the wire turns undefined into null', () => {
  expect(draftKey('fix the store', null)).toBe(draftKey('fix the store', []))
})

it('keeps the route shown when the box is emptied before the message arrives (attachments are stored first)', async () => {
  const drafts = new DraftRoutes()
  const shown = to('/w/garden')
  await drafts.ask('s', draftKey('water it'), async () => shown)
  await drafts.ask('s', draftKey(''), async () => null)
  expect(await drafts.take('s', draftKey('water it'))).toBe(shown)
})

it('forgets a route once two newer drafts were asked about', async () => {
  const drafts = new DraftRoutes()
  for (const text of ['one', 'two', 'three']) await drafts.ask('s', draftKey(text), async () => to(`/w/${text}`))
  expect(drafts.take('s', draftKey('one'))).toBeUndefined()
})
