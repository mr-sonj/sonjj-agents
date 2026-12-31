import { describe, expect, test } from 'bun:test'
import { deviceName, makeInvite, readDeviceName, readInvite } from './invite'
import type { Invite } from './types'

const secret = 'a'.repeat(43)
const invite: Invite = {
  device: Array(8).fill('ABCDEF2').join('-'), addresses: ['tcp://example.com:22100'], folder: 'share-12345678', name: 'Tài liệu 📁', secret, outside: false,
}
const changed = (change: object) => makeInvite({ ...invite, ...change } as Invite)

describe('invite link', () => {
  test('comes back the same', () => expect(readInvite(makeInvite(invite))).toEqual(invite))
  test('is found inside a message', () => expect(readInvite(`Vào đây nhé: ${makeInvite(invite)}\ncảm ơn`)).toEqual(invite))
  test('is refused when broken', () => {
    const link = makeInvite(invite)
    for (const bad of ['', 'hello', link.slice(0, -9), `${link}${'A'.repeat(5000)}`, changed({ device: 'x' }), changed({ secret: 'short' }),
      changed({ folder: '../x' }), changed({ name: ' ' }), changed({ addresses: [] }), changed({ addresses: ['file:///etc'] })]) expect(readInvite(bad)).toBeNull()
  })
  test('needs no address when the machines find each other', () => expect(readInvite(changed({ addresses: [], outside: true }))?.outside).toBe(true))
})

describe('device name', () => {
  test('keeps accents and dots', () => expect(readDeviceName(deviceName(secret, 'Lan N. Nguyễn'))).toEqual({ secret, name: 'Lan N. Nguyễn' }))
  test('drops what cannot be seen', () => expect(readDeviceName(`sj1.${secret}.La\u202e\nn`)?.name).toBe('Lan'))
  test('of someone else is not ours', () => {
    expect(readDeviceName('MacBook')).toBeNull()
    expect(readDeviceName(`sj1.${secret}. `)).toBeNull()
  })
})
