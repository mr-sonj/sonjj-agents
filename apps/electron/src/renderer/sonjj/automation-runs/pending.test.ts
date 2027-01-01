import { expect, it } from 'bun:test'
import { promptsAfterTurn, reconcilePending } from './pending'

const ask = (requestId: string, sessionId = 's') => ({ requestId, sessionId, toolName: 'Bash', description: '' })
const held = (...requests: ReturnType<typeof ask>[]) => new Map([['s', requests]])
const ids = (pending: Map<string, { requestId: string }[]>) => [...pending.values()].flat().map(r => r.requestId)
const since = (known: string[] = [], resolved: string[] = []) => ({ known: new Set(known), resolved: new Set(resolved) })

it('restores what was asked while the app was closed', () => {
  expect(ids(reconcilePending(new Map(), [ask('1'), ask('2')], since()))).toEqual(['1', '2'])
})
it('drops what was answered elsewhere', () => {
  expect(reconcilePending(held(ask('1')), [], since(['1'])).size).toBe(0)
})
it('keeps what came in while asking, once', () => {
  expect(ids(reconcilePending(held(ask('1'), ask('2')), [ask('1'), ask('2')], since(['1'])))).toEqual(['1', '2'])
  expect(ids(reconcilePending(held(ask('2')), [], since()))).toEqual(['2'])
})
it('does not bring back what was answered while asking', () => {
  expect(reconcilePending(new Map(), [ask('1')], since([], ['1'])).size).toBe(0)
})

/** What a chat with one prompt is left with when its turn ends; `server`: the prompts it lists, null when it can't tell. */
async function afterTurn(backgroundTasksAlive: boolean | undefined, server: ReturnType<typeof ask>[] | null) {
  let pending = held(ask('1'))
  await promptsAfterTurn({ backgroundTasksAlive }, async () => {
    if (!server) return false
    pending = reconcilePending(pending, server, since(['1'])) as typeof pending
    return true
  }, () => { pending = new Map() })
  return ids(pending)
}
it('keeps the prompt of an agent that runs on after the turn', async () => {
  expect(await afterTurn(true, [ask('1')])).toEqual(['1'])
})
it('drops the prompts of a turn that ended otherwise', async () => {
  expect(await afterTurn(true, [])).toEqual([])
  expect(await afterTurn(true, null)).toEqual([])
  expect(await afterTurn(undefined, [ask('1')])).toEqual([])
})
