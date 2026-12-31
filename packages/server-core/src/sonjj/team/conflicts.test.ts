import { afterEach, beforeEach, expect, test } from 'bun:test'
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Merger, type Item } from './conflicts'

const START = 'one\ntwo\nthree\n'
const COPY = 'a.sync-conflict-20260102-030405-ABCDEFG.md'
const push = async () => {}
let dir: string
let merger: Merger

const write = (name: string, text: string) => writeFile(join(dir, 'f', name), text)
const read = (name: string) => readFile(join(dir, 'f', name), 'utf8')
const items = async (): Promise<Item[]> => Promise.all((await readdir(join(dir, 'f'))).map(async path => {
  const { mtimeMs, size } = await stat(join(dir, 'f', path))
  return { path, modified: mtimeMs, size }
}))

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'merger-'))
  await Bun.write(join(dir, 'f', 'a.md'), START)
  merger = new Merger(join(dir, 'f'), join(dir, 'bases'), join(dir, 'versions'), 10)
})
afterEach(() => rm(dir, { recursive: true, force: true }))

const agree = async (from: number) => {
  await merger.remember(await items(), from)
  await merger.remember(await items(), from + 10)
}

test('the text that won a conflict is not taken for the one both started from', async () => {
  await agree(0)
  await write('a.md', 'ONE\ntwo\nthree\n')
  // The others have the winner, and have not told of the copy yet
  await merger.remember(await items(), 20)
  await write(COPY, 'one\ntwo\nTHREE\n')
  await agree(25)
  expect(await merger.settle(await items(), push)).toEqual([])
  expect(await read('a.md')).toBe('ONE\ntwo\nTHREE\n')
})

test('with the wrong start, a person decides', async () => {
  await agree(0)
  await write(COPY, 'one\ntwo\nTHREE\n')
  expect(await merger.settle(await items(), push)).toEqual([{ original: 'a.md', copy: COPY }])
  expect([await read('a.md'), await read(COPY)]).toEqual([START, 'one\ntwo\nTHREE\n'])
})

test('a text is taken as the start only once it stays', async () => {
  await merger.remember(await items(), 0)
  expect([merger.due(9), merger.due(10)]).toEqual([false, true])
  await merger.remember(await items(), 10)
  expect(merger.due(1000)).toBe(false)
})

test('an earlier text of this machine is not in conflict with its later one', async () => {
  await agree(0)
  for (const text of ['one a\ntwo\nthree\n', 'one a b\ntwo\nthree g\n']) {
    await write('a.md', text)
    await merger.wrote('a.md')
  }
  await write(COPY, 'one a\ntwo\nthree\n')
  expect(await merger.settle(await items(), push)).toEqual([])
  expect(await read('a.md')).toBe('one a b\ntwo\nthree g\n')
  // But when the other person's text took its place, both are asked about
  await write('a.md', 'one x\ntwo\nthree\n')
  await write(COPY, 'one a\ntwo\nthree\n')
  expect(await merger.settle(await items(), push)).toHaveLength(1)
})

test('after a start of the app, a start both had is not written again, and one of a gone file goes', async () => {
  await write('pic.png', '\0\0')
  await write('b.md', 'b')
  await agree(0)
  expect(await readdir(join(dir, 'bases'))).toHaveLength(2)
  await rm(join(dir, 'f', 'b.md'))
  merger = new Merger(join(dir, 'f'), join(dir, 'bases'), join(dir, 'versions'), 10)
  const [before] = await readdir(join(dir, 'bases'))
  const { ctimeMs } = await stat(join(dir, 'bases', before!))
  await merger.remember((await items()).filter(item => item.path === 'a.md'), 50)
  expect(merger.due(1000)).toBe(false)
  const left = await readdir(join(dir, 'bases'))
  expect(left).toHaveLength(1)
  if (left[0] === before) expect((await stat(join(dir, 'bases', before!))).ctimeMs).toBe(ctimeMs)
})

test('one file that cannot be written does not stop the others', async () => {
  await write('b.md', START)
  await agree(0)
  const other = COPY.replace('a.', 'b.')
  for (const name of ['a', 'b']) {
    await write(`${name}.md`, 'ONE\ntwo\nthree\n')
    await write(COPY.replace('a.', `${name}.`), 'one\ntwo\nTHREE\n')
  }
  await chmod(join(dir, 'f', 'a.md'), 0o444)
  expect(await merger.settle((await items()).sort((a, b) => a.path < b.path ? -1 : 1), push)).toEqual([{ original: 'a.md', copy: COPY }])
  expect(await read('b.md')).toBe('ONE\ntwo\nTHREE\n')
  expect(await readdir(join(dir, 'f'))).not.toContain(other)
})

test('two old versions within a second are both kept', async () => {
  const again = COPY.replace('030405', '030406')
  await write(COPY, 'first')
  await write(again, 'second')
  await merger.decide(COPY, 'copy', push)
  await merger.decide(again, 'copy', push)
  expect(await readdir(join(dir, 'versions'))).toHaveLength(2)
})

test('the text of somebody else that is on disk by now is not taken for the one written here', async () => {
  await agree(0)
  await write('a.md', 'theirs\ntwo\nthree\n')
  await merger.wrote('a.md', 'mine\ntwo\nthree\n')
  await write(COPY, 'mine\ntwo\nthree\n')
  expect(await merger.settle(await items(), push)).toHaveLength(1)
})
