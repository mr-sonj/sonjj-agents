import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Drafts } from './drafts'

const text = (first: string, last: string) => `one${first}\ntwo\nthree${last}\n`
const ITEMS = [{ path: 'a.md', modified: 0, size: 0 }]
let dir: string
let guest: Drafts
let owner: Drafts
const read = () => readFile(join(dir, 'f/a.md'), 'utf8')
const type = (content: string) => writeFile(join(dir, 'f/a.md'), content)

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'drafts-'))
  await Bun.write(join(dir, 'f/a.md'), text('', ''))
  await writeFile(join(dir, 'secret'), 'mine')
  // Both see the same folder here, as after syncing
  guest = new Drafts(join(dir, 'f'), 'GGGGGGG', async () => {})
  owner = new Drafts(join(dir, 'f'), 'OOOOOOO', async () => {})
  await owner.take(ITEMS)
})
afterEach(() => rm(dir, { recursive: true, force: true }))

test('what a guest types goes in beside what the owner types, also when it was typed into an older text', async () => {
  await type(text(' o1', ''))
  await guest.send('a.md', text('', ''), text('', ' g1'))
  await owner.take(ITEMS)
  expect(await read()).toBe(text(' o1', ' g1'))
  await type(text(' o1 o2', ' g1'))
  await guest.send('a.md', text(' o1', ''), text(' o1', ' g1 g2'))
  await owner.take(ITEMS)
  expect(await read()).toBe(text(' o1 o2', ' g1 g2'))
  // Sent again: nothing twice
  await guest.send('a.md', text(' o1', ''), text(' o1', ' g1 g2'))
  await owner.take(ITEMS)
  expect(await read()).toBe(text(' o1 o2', ' g1 g2'))
})

test('the same line in two ways changes nothing', async () => {
  await type(text(' o1', ''))
  await guest.send('a.md', text('', ''), text(' g1', ''))
  await owner.take(ITEMS)
  expect(await read()).toBe(text(' o1', ''))
})

test('only shared files are written, and nothing left from before the app started', async () => {
  for (const path of ['../secret', join(dir, 'secret'), 'other.md']) {
    await guest.send(path, 'mine', 'yours')
    await owner.take(ITEMS)
  }
  expect(await readFile(join(dir, 'secret'), 'utf8')).toBe('mine')
  await guest.send('a.md', text('', ''), text('', ' old'))
  await new Drafts(join(dir, 'f'), 'OOOOOOO', async () => {}).take(ITEMS)
  expect(await read()).toBe(text('', ''))
})
