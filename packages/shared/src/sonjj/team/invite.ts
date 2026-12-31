import type { Invite } from './types'

const LINK = 'sonjjagents://action/join-share?i='
const MAX_LENGTH = 4096
const DEVICE = /^[A-Z2-7]{7}(-[A-Z2-7]{7}){7}$/
const SECRET = /^[A-Za-z0-9_-]{43}$/
const FOLDER = /^[a-z0-9-]{8,64}$/
const ADDRESS = /^tcp:\/\/[^\s/]+:\d{1,5}$/

const encode = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const decode = (text: string) =>
  new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0)))

export function makeInvite(invite: Invite): string {
  const { device, addresses, folder, name, secret, outside } = invite
  return LINK + encode(JSON.stringify({ v: 1, d: device, a: addresses, f: folder, n: name, s: secret, o: outside }))
}

/** Finds the link in whatever was pasted, a whole chat message included */
export function readInvite(text: string): Invite | null {
  const code = /[?&]i=([A-Za-z0-9_-]+)/.exec(text)?.[1]
  if (!code || code.length > MAX_LENGTH) return null
  try {
    const { v, d, a, f, n, s, o } = JSON.parse(decode(code)) as Record<string, unknown>
    if (v !== 1 || typeof d !== 'string' || !DEVICE.test(d) || typeof f !== 'string' || !FOLDER.test(f)) return null
    if (typeof s !== 'string' || !SECRET.test(s) || typeof n !== 'string' || !n.trim() || n.length > 200) return null
    if (!Array.isArray(a) || a.length > 8 || !a.every(item => typeof item === 'string' && ADDRESS.test(item))) return null
    if (a.length === 0 && o !== true) return null
    return { device: d, addresses: a as string[], folder: f, name: n, secret: s, outside: o === true }
  } catch {
    return null
  }
}

/** Syncthing gives a device's name to the machine it connects to, after checking that machine's certificate */
export const deviceName = (secret: string, name: string) => `sj1.${secret}.${name.trim().slice(0, 60)}`

export function readDeviceName(text: string): { secret: string; name: string } | null {
  const [, secret, name] = /^sj1\.([A-Za-z0-9_-]{43})\.(.*)$/s.exec(text) ?? []
  // Shown to the owner: no line breaks, no invisible characters
  const shown = name?.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim()
  return secret && shown ? { secret, name: shown } : null
}
