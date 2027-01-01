import { expect, it } from 'bun:test'
import { isSendingWithoutReplying, sendAsReply, sendWithoutReplying } from './reply'

it('holds only while the message is being sent', () => {
  let during = false
  sendWithoutReplying(() => { during = isSendingWithoutReplying() })
  expect([during, isSendingWithoutReplying()]).toEqual([true, false])
})
it('ends when sending throws', () => {
  expect(() => sendWithoutReplying(() => { throw new Error('x') })).toThrow('x')
  expect(isSendingWithoutReplying()).toBe(false)
})
it('does not reach past an await', async () => {
  let after: Promise<boolean> | undefined
  sendWithoutReplying(() => { after = Promise.resolve().then(isSendingWithoutReplying) })
  expect(await after).toBe(false)
})
it('is a reply after all when words of the user go with it', () => {
  const during: boolean[] = []
  sendWithoutReplying(() => {
    sendAsReply(() => during.push(isSendingWithoutReplying()))
    during.push(isSendingWithoutReplying())
  })
  expect(during).toEqual([false, true])
})
