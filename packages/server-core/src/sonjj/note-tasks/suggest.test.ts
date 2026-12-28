import { afterEach, beforeEach, expect, mock, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { walk } from '../files/walk'
import { type Route, suggestPlace } from './suggest'

let root: string
const at = (name: string) => join(root, name)
const put = (...names: string[]) => {
  for (const name of names) {
    mkdirSync(dirname(at(name)), { recursive: true })
    writeFileSync(at(name), '')
  }
}
const NONE = { projectId: null, folder: null }
const suggest = async (file: string, message: string, route: Route | null = null, names = ['ptext', 'ops', 'ops/sub']) =>
  suggestPlace(root, names.map(name => ({ id: name, folder: name === 'ROOT' ? root : at(`03/${name}`) })), { file, message }, await walk(root), route)

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'suggest-')))
  put('01/2026-12-28.md', '02/idea.md', '03/ptext/AGENTS.md', '03/ptext/progress.md', '03/ops/AGENTS.md', '03/ops/sub/n.md', '03/ops/261224-x/AGENTS.md', '03/ops/261224-x/data/n.md', '03/ops/loose/n.md')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

test('a note in a project: that one, at the nearest AGENTS.md', async () => {
  const route = mock(async () => at('03/ptext'))
  expect(await suggest('/03/ops/261224-x/data/n.md', 'xem 03/ptext/AGENTS.md', route)).toEqual({ projectId: 'ops', folder: at('03/ops/261224-x') })
  expect(await suggest('/03/ops/loose/n.md', '', route)).toEqual({ projectId: 'ops', folder: at('03/ops') })
  expect(route).not.toHaveBeenCalled()
})

test('the deepest of nested projects, never above its folder', async () => {
  expect(await suggest('/03/ops/sub/n.md', '')).toEqual({ projectId: 'ops/sub', folder: at('03/ops/sub') })
})

test('the one project named in the details', async () => {
  const expected = { projectId: 'ptext', folder: at('03/ptext') }
  for (const message of ['Project: 03/ptext/AGENTS.md (spec).', 'xem [[progress]]', 'xem [[03/ptext/progress|x]] và [[idea]]', 'xem [a](../03/ptext/progress.md)']) {
    expect(await suggest('/01/2026-12-28.md', message)).toEqual(expected)
  }
})

test('two projects named: the router decides', async () => {
  const message = 'xem 03/ops/AGENTS.md và 03/ptext/AGENTS.md'
  expect(await suggest('/01/2026-12-28.md', message)).toEqual(NONE)
  expect(await suggest('/01/2026-12-28.md', message, async () => at('03/ops/261224-x'))).toEqual({ projectId: 'ops', folder: at('03/ops/261224-x') })
})

test('nothing certain: both empty', async () => {
  expect(await suggest('/01/2026-12-28.md', 'Gọi điện, xem https://a.b/03/ptext')).toEqual(NONE)
  expect(await suggest('/01/2026-12-28.md', 'Gọi điện', async () => null)).toEqual(NONE)
  expect(await suggest('/01/2026-12-28.md', 'Gọi điện', async () => { throw new Error('no model') })).toEqual(NONE)
})

test('a folder outside every project has no project', async () => {
  expect(await suggest('/01/2026-12-28.md', 'Gọi điện', async () => at('02'))).toEqual({ projectId: null, folder: at('02') })
})

test('a project that is the whole root says nothing', async () => {
  expect(await suggest('/01/2026-12-28.md', '', null, ['ROOT'])).toEqual(NONE)
})
