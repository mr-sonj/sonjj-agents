import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Presence } from './presence'

let folder: string
let time = 0
const make = (device: string, name: string) => new Presence(folder, device, name, async () => {}, () => time)
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), 'presence-')) })
afterEach(() => rm(folder, { recursive: true }))

test('others see it, whatever way the accents are stored, until it ends', async () => {
  const lan = make('AAAAAAA', 'Lan')
  const me = make('BBBBBBB', 'Me')
  await lan.start('Ghi chú/á.md'.normalize('NFD'))
  expect((await me.others()).get('Ghi chú/á.md'.normalize('NFC'))).toBe('Lan')
  expect((await lan.others()).size).toBe(0)
  await lan.end('Ghi chú/á.md'.normalize('NFC'))
  expect((await me.others()).size).toBe(0)
})

test('a machine that went away stops counting after a minute, one that renews does not', async () => {
  const lan = make('AAAAAAA', 'Lan')
  const me = make('BBBBBBB', 'Me')
  await lan.start('a.md')
  await me.others()
  time += 50_000
  await lan.start('a.md')
  await lan.renew()
  expect((await me.others()).size).toBe(1)
  time += 50_000
  expect((await me.others()).size).toBe(1)
  time += 11_000
  expect((await me.others()).size).toBe(0)
})

test('a broken file is skipped', async () => {
  await make('AAAAAAA', 'Lan').start('a.md')
  await writeFile(join(folder, '.sonjj/editing/CCCCCCC.json'), '{"name":')
  expect([...await make('BBBBBBB', 'Me').others()]).toEqual([['a.md', 'Lan']])
})

test('the person goes on when the agent is done, and the other way round', async () => {
  const lan = make('AAAAAAA', 'Lan')
  const me = make('BBBBBBB', 'Me')
  await lan.start('a.md')
  await lan.start('a.md', 'agent')
  expect(await lan.end('a.md', 'agent')).toBe(false)
  expect((await me.others()).get('a.md')).toBe('Lan')
  expect(await lan.end('a.md')).toBe(true)
  expect((await me.others()).size).toBe(0)
})

test('an app that closed without a word is not renewed for ever', async () => {
  const lan = make('AAAAAAA', 'Lan')
  const me = make('BBBBBBB', 'Me')
  await lan.start('a.md')
  for (let i = 0; i < 6; i++) { time += 20_000; await lan.renew(); await me.others() }
  expect((await me.others()).size).toBe(0)
})
