import { describe, expect, it } from 'bun:test'
import type { FolderDraft, FolderSuggestions } from '@craft-agent/shared/protocol'
import { createSuggestionLoader, type SuggestionState } from './suggestion-loader'

const DELAY = 15
const wait = (ms = DELAY * 3) => new Promise(resolve => setTimeout(resolve, ms))
const answer = (auto: string, extra: Partial<FolderSuggestions> = {}): FolderSuggestions => ({ mode: 'auto', root: '/w', auto, likely: [auto], recent: [], ...extra })

/** A loader whose calls are answered by hand. */
function setup() {
  const calls: { draft: FolderDraft; resolve: (value: FolderSuggestions | null) => void; reject: (error: Error) => void }[] = []
  const states: SuggestionState[] = []
  const loader = createSuggestionLoader({
    ask: draft => new Promise((resolve, reject) => { calls.push({ draft, resolve, reject }) }),
    onChange: state => { states.push(state) },
    delayMs: DELAY,
  })
  return { loader, calls, last: () => states.at(-1)!, states }
}

describe('createSuggestionLoader', () => {
  it('asks at once for the first draft, later once typing stops, with the last text', async () => {
    const { loader, calls } = setup()
    loader.update({ text: '' })
    expect(calls.map(call => call.draft.text)).toEqual([''])
    for (const text of ['p', 'pr', 'prices']) loader.update({ text })
    expect(calls).toHaveLength(1)
    await wait()
    expect(calls.map(call => call.draft.text)).toEqual(['', 'prices'])
  })

  it('does not ask again for a draft that did not change', async () => {
    const { loader, calls } = setup()
    loader.update({ text: 'prices' })
    loader.update({ text: 'prices ' })
    await wait()
    expect(calls).toHaveLength(1)
  })

  it('keeps the old suggestions while it waits', async () => {
    const { loader, calls, last } = setup()
    loader.update({ text: 'a b' })
    calls[0]!.resolve(answer('/w/a'))
    await wait(0)
    expect(last()).toEqual({ suggestions: answer('/w/a'), pending: false })
    loader.update({ text: 'a b c' })
    expect(last()).toEqual({ suggestions: answer('/w/a'), pending: true })
  })

  it('drops a late answer to an older draft', async () => {
    const { loader, calls, last } = setup()
    loader.update({ text: 'a a' })
    loader.update({ text: 'b b' })
    await wait()
    calls[1]!.resolve(answer('/w/b'))
    calls[0]!.resolve(answer('/w/a'))
    await wait(0)
    expect(last().suggestions!.auto).toBe('/w/b')
  })

  it('drops the answer to a draft that changed while it was on its way', async () => {
    const { loader, calls, last } = setup()
    loader.update({ text: 'a a' })
    loader.update({ text: 'b b' })
    calls[0]!.resolve(answer('/w/a'))
    await wait(0)
    expect(last()).toEqual({ suggestions: null, pending: true })
  })

  it('says nothing after dispose', async () => {
    const { loader, calls, states } = setup()
    loader.update({ text: 'a a' })
    loader.update({ text: 'b b' })
    const before = states.length
    loader.dispose()
    calls[0]!.resolve(answer('/w/a'))
    await wait()
    expect(calls).toHaveLength(1)
    expect(states).toHaveLength(before)
  })

  it('has no suggestions when the call fails, as on an older server', async () => {
    const { loader, calls, last } = setup()
    loader.update({ text: 'a a' })
    calls[0]!.resolve(answer('/w/a'))
    await wait(0)
    loader.update({ text: 'b b' })
    await wait()
    calls[1]!.reject(new Error('No handler for sessions:suggestFolders'))
    await wait(0)
    expect(last()).toEqual({ suggestions: null, pending: false })
  })

  it('asks at once on reload, and keeps the likely folders once the user picked one', async () => {
    const { loader, calls, last } = setup()
    loader.update({ text: 'a a' })
    calls[0]!.resolve(answer('/w/a', { likely: ['/w/a', '/w/b'] }))
    await wait(0)
    loader.reload()
    expect(calls).toHaveLength(2)
    calls[1]!.resolve({ mode: 'picked', root: '/w', auto: null, likely: [], recent: [] })
    await wait(0)
    expect(last().suggestions).toMatchObject({ mode: 'picked', likely: ['/w/a', '/w/b'] })
  })
})
