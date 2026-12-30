import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { getSessionFilePath } from '@craft-agent/shared/sessions'
import type { BoxRef, NoteTasksOperations } from '@craft-agent/shared/sonjj/note-tasks/types'
import { Explorer, type ExplorerRequest } from '../files/operations'
import { allBoxes, boxesIn, findBoxes } from './boxes'
import { runNoteTasks } from './index'
import { foldersOf, tickBoxes } from './notes'
import { readLinks } from './saved'

let base: string
let root: string
let ws: string
let explorer: Explorer

const put = (name: string, text: string) => {
  const path = join(root, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}
const read = (name: string) => readFileSync(join(root, name), 'utf8')
const ask = <Op extends keyof NoteTasksOperations>(op: Op, request: NoteTasksOperations[Op]['request'], by = explorer) =>
  runNoteTasks(root, ws, by, { op, ...request } as never, async () => '', async () => {}) as Promise<NoteTasksOperations[Op]['result']>
const ON = { enabled: true, everywhere: false }
const save = (folders: string[], skip: string[] = []) => ask('noteTasksSaveSettings', { ...ON, folders, skip })
const session = (id: string) => {
  const path = getSessionFilePath(ws, id)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, '{}\n')
  return path
}
const refs = (file: string, ...texts: string[]): BoxRef[] =>
  [...allBoxes(boxesIn(`/${file}`, read(file)))].map(box => box.ref).filter(ref => texts.includes(ref.text))
const tick = (boxes: BoxRef[], by = explorer) => tickBoxes(by, root, { ...ON, folders: ['d'], skip: [] }, boxes)

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'note-tasks-')))
  root = join(base, 'root')
  ws = join(base, 'ws')
  for (const folder of [root, ws, join(base, 'outside')]) mkdirSync(folder)
  explorer = new Explorer(root, ws, async () => {}, () => [])
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

test('off until it is turned on, then everywhere', async () => {
  put('d/2026-12-28.md', '- [ ] A')
  put('other/b.md', '- [ ] B')
  const settings = await ask('noteTasksSettings', {})
  expect(settings).toEqual({ enabled: false, everywhere: true, folders: [], skip: [], follow: [] })
  expect((await ask('noteTasksList', {})).notes).toEqual([])
  await ask('noteTasksSaveSettings', { ...settings, enabled: true })
  expect((await ask('noteTasksList', {})).notes.map(note => note.file)).toEqual(['/d/2026-12-28.md', '/other/b.md'])
  // The folders are kept for when they are wanted again
  await ask('noteTasksSaveSettings', { enabled: true, everywhere: true, folders: ['d'], skip: ['other'] })
  expect((await ask('noteTasksList', {})).notes.map(note => note.file)).toEqual(['/d/2026-12-28.md'])
  expect((await ask('noteTasksSettings', {})).folders).toEqual(['d'])
})

test('settings stay inside the working directory', async () => {
  expect(await save([' d/ ', 'd', '', join(root, 'e')], ['./d/x.md'])).toEqual({ ...ON, folders: ['d', 'e'], skip: ['d/x.md'], follow: [] })
  expect(await ask('noteTasksSettings', {})).toEqual({ ...ON, folders: ['d', 'e'], skip: ['d/x.md'], follow: [] })
  await expect(save(['../outside'])).rejects.toThrow()
  await expect(save([join(base, 'outside')])).rejects.toThrow()
  expect((await ask('noteTasksSettings', {})).folders).toEqual(['d', 'e'])
})

test('lists open boxes, newest note first, without what is skipped', async () => {
  put('d/2026-12-24.md', '- [ ] Cũ\n- [x] Xong')
  put('d/w/2026-W52.md', '- [x] Cha\n\t- [ ] Con')
  put('d/2026-12-28.md', '- [x] Xong hết')
  put('d/TEMPLATE.md', '- [ ] Mẫu')
  put('d/old/a.md', '- [ ] Bỏ')
  put('d/.hidden/x.md', '- [ ] Ẩn')
  put('other/a.md', '- [ ] Ngoài')
  await save(['d', 'd/w'], ['d/TEMPLATE.md', 'd/old'])
  const list = await ask('noteTasksList', {})
  expect(list.notes.map(note => [note.file, note.path, note.tasks.map(task => task.title)])).toEqual([
    ['/d/w/2026-W52.md', join(root, 'd/w/2026-W52.md'), ['Cha']],
    ['/d/2026-12-24.md', join(root, 'd/2026-12-24.md'), ['Cũ']],
  ])
  expect(list).toMatchObject({ more: false, missingFolders: [], notTicked: [] })
})

test('2000 tasks at most, and says so', async () => {
  put('d/a.md', Array.from({ length: 2001 }, (_, i) => `- [ ] Task ${i}`).join('\n'))
  await save(['d'])
  const list = await ask('noteTasksList', {})
  expect([list.notes[0]!.tasks.length, list.more]).toEqual([2000, true])
})

test('a folder that is gone is named, and links stay', async () => {
  put('d/a.md', '- [ ] A')
  await save(['d'])
  session('s1')
  await ask('noteTasksLink', { sessionId: 's1', boxes: refs('d/a.md', 'A') })
  renameSync(join(root, 'd'), join(root, 'moved'))
  expect(await ask('noteTasksList', {})).toMatchObject({ notes: [], missingFolders: ['d'] })
  expect(readLinks(ws).map(link => link.sessionId)).toEqual(['s1'])
})

test('a box belongs to one session, until that one is deleted', async () => {
  put('d/a.md', '- [ ] A\n- [ ] B')
  await save(['d'])
  const file = session('s1')
  session('s2')
  const boxes = refs('d/a.md', 'A')
  const both = await Promise.allSettled(['s1', 's2'].map(sessionId => ask('noteTasksLink', { sessionId, boxes })))
  expect(both.map(({ status }) => status)).toEqual(['fulfilled', 'rejected'])
  const owners = async () => (await ask('noteTasksList', {})).notes[0]!.tasks.map(task => task.sessionId)
  expect(await owners()).toEqual(['s1', undefined])
  rmSync(file)
  expect(await owners()).toEqual([undefined, undefined])
  await ask('noteTasksLink', { sessionId: 's2', boxes })
  expect(await owners()).toEqual(['s2', undefined])
  expect(readLinks(ws).map(link => link.sessionId)).toEqual(['s2'])
})

test('a box that could not be told from another is not linked', async () => {
  put('d/a.md', '- [ ] A\n- [ ] A')
  await save(['d'])
  session('s1')
  await expect(ask('noteTasksLink', { sessionId: 's1', boxes: refs('d/a.md', 'A').slice(0, 1) })).rejects.toThrow()
  expect(readLinks(ws)).toEqual([])
})

test('ticks what was chosen, a parent only when nothing below it is left', async () => {
  put('d/a.md', '- [ ] Cha\r\n\t- [ ] Một\r\n\t- [ ] Hai\r\n')
  expect(await tick(refs('d/a.md', 'Cha', 'Một'))).toEqual({ missing: [] })
  expect(read('d/a.md')).toBe('- [ ] Cha\r\n\t- [x] Một\r\n\t- [ ] Hai\r\n')
  expect(await tick(refs('d/a.md', 'Cha', 'Hai'))).toEqual({ missing: [] })
  expect(read('d/a.md')).toBe('- [x] Cha\r\n\t- [x] Một\r\n\t- [x] Hai\r\n')
})

test('ticks in every note, and names the box it did not find', async () => {
  put('d/a.md', '- [ ] A <!-- mission:a -->')
  put('d/b.md', '- [ ] A <!-- mission:a -->')
  const gone: BoxRef = { file: '/d/a.md', text: 'Gone', parents: [] }
  expect(await tick([...refs('d/a.md', 'A'), gone])).toEqual({ missing: [gone] })
  expect([read('d/a.md'), read('d/b.md')]).toEqual(['- [x] A <!-- mission:a -->', '- [x] A <!-- mission:a -->'])
})

/** An explorer where someone else writes to the note just before the first `times` writes. */
function disturbed(times: number, change: () => void): Explorer {
  const other = new Explorer(root, ws, async () => {}, () => [])
  const run = other.run.bind(other)
  other.run = async (request: ExplorerRequest) => {
    if (request.op === 'write' && times-- > 0) change()
    return run(request)
  }
  return other
}

test('a note changed while ticking keeps the change', async () => {
  put('d/a.md', '- [ ] A')
  const by = disturbed(1, () => put('d/a.md', 'mới\n\n- [ ] A'))
  expect(await tick(refs('d/a.md', 'A'), by)).toEqual({ missing: [] })
  expect(read('d/a.md')).toBe('mới\n\n- [x] A')
})

test('a note that keeps changing is left alone', async () => {
  put('d/a.md', '- [ ] A')
  let added = ''
  const boxes = refs('d/a.md', 'A')
  const by = disturbed(5, () => put('d/a.md', `${added += 'x\n\n'}- [ ] A`))
  expect(await tick(boxes, by)).toEqual({ missing: boxes })
  expect(read('d/a.md')).toBe(`${added}- [ ] A`)
})

test('a tick from the list tells equal boxes apart by the line', async () => {
  put('d/a.md', '- [ ] A\n- [ ] A')
  await save(['d'])
  const [box] = refs('d/a.md', 'A')
  const { version } = (await ask('noteTasksList', {})).notes[0]!
  expect(await ask('noteTasksTick', { box: box!, line: 2, version })).toBe(true)
  expect(read('d/a.md')).toBe('- [ ] A\n- [x] A')
  put('d/a.md', '- [ ] B')
  expect(await ask('noteTasksTick', { box: box!, line: 1, version })).toBe(false)
  expect(read('d/a.md')).toBe('- [ ] B')
})

test('done looks for a box elsewhere only when its own note was looked for', async () => {
  put('daily/2026-12-24.md', '- [ ] Check')
  put('weekly/2026-W52.md', '- [ ] Check')
  const box = refs('daily/2026-12-24.md', 'Check')
  const settings = { ...ON, folders: ['daily', 'weekly'], skip: [] as string[] }
  const weekly = () => readFileSync(join(root, 'weekly/2026-W52.md'), 'utf8')
  renameSync(join(root, 'daily'), join(root, 'away'))
  expect((await tickBoxes(explorer, root, settings, box)).missing).toEqual(box)
  renameSync(join(root, 'away'), join(root, 'daily'))
  for (const changed of [{ ...ON, folders: ['weekly'], skip: [] }, { ...settings, skip: ['daily'] }]) {
    expect((await tickBoxes(explorer, root, changed, box)).missing).toEqual(box)
  }
  writeFileSync(join(root, 'daily/2026-12-24.md'), Buffer.from([0x2d, 0x20, 0xff, 0xfe, 0x00]))
  expect((await tickBoxes(explorer, root, settings, box)).missing).toEqual(box)
  expect(weekly()).toBe('- [ ] Check')
  rmSync(join(root, 'daily/2026-12-24.md'))
  expect((await tickBoxes(explorer, root, settings, box)).missing).toEqual([])
  expect(weekly()).toBe('- [x] Check')
})

test('a click ticks the box that was seen, or none', async () => {
  const text = '- [ ] X\n\t- [ ] Test\n- [ ] Y\n\t- [ ] Test\n- [ ] Same\n- [ ] Same'
  put('d/a.md', text)
  await save(['d'])
  const { version, tasks } = (await ask('noteTasksList', {})).notes[0]!
  const [, y, , same] = tasks
  put('d/a.md', `one\ntwo\n${text}`)
  expect(await ask('noteTasksTick', { box: y!.children[0]!.ref, line: 4, version })).toBe(true)
  expect(readFileSync(join(root, 'd/a.md'), 'utf8')).toBe(`one\ntwo\n${text.replace('- [ ] Y\n\t- [ ] Test', '- [ ] Y\n\t- [x] Test')}`)
  // Two alike, and the lines have moved
  expect(await ask('noteTasksTick', { box: same!.ref, line: 6, version })).toBe(false)
  const now = (await ask('noteTasksList', {})).notes[0]!
  expect(await ask('noteTasksTick', { box: same!.ref, line: 8, version: now.version })).toBe(true)
  expect(readFileSync(join(root, 'd/a.md'), 'utf8').endsWith('- [ ] Same\n- [x] Same')).toBe(true)
})

test('what was ticked by hand can be found and opened again', async () => {
  const text = '- [ ] A\n- [/] Same\n- [ ] Same\n- [ ] B\r\n'
  put('d/a.md', text)
  await save(['d'])
  const list = () => ask('noteTasksList', {})
  const ticked = async () => (await list()).ticked!.map(({ title, line }) => [title, line])
  for (const line of [2, 3, 1]) {
    const note = (await list()).notes[0]!
    expect(await ask('noteTasksTick', { box: note.tasks[line - 1]!.ref, line, version: note.version })).toBe(true)
  }
  expect(await ticked()).toEqual([['A', 1], ['Same', 3], ['Same', 2]])
  const [a, , same] = (await list()).ticked!
  // Right after a tick, the new version of the note is not known yet
  expect(await ask('noteTasksUntick', { box: a!.box, line: 1 })).toBe(true)
  expect(await ask('noteTasksUntick', { box: same!.box, line: 2 })).toBe(true)
  expect(read('d/a.md')).toBe('- [ ] A\n- [/] Same\n- [x] Same\n- [ ] B\r\n')
  expect(await ticked()).toEqual([['Same', 3]])

  put('d/a.md', `new\n\n${read('d/a.md').replace('- [/] Same\n', '')}`)
  const [moved] = (await list()).ticked!
  expect(moved).toMatchObject({ title: 'Same', line: 4, path: join(root, 'd/a.md') })
  expect(await ask('noteTasksUntick', moved!)).toBe(true)
  expect(read('d/a.md')).toBe('new\n\n- [ ] A\n- [ ] Same\n- [ ] B\r\n')
  expect(await ticked()).toEqual([])
})

test('lists what is ticked in any way, by hand first, without the steps of what is done', async () => {
  put('d/2026-12-28.md', '- [x] Done\n\t- [x] Its step\n- [ ] Open\n\t- [x] Step\n- [ ] By hand')
  put('d/2026-12-27.md', '- [x] All done')
  put('d/todo.md', '- [x] Undated')
  put('d/guide.md', '- [x] Guide')
  await ask('noteTasksSaveSettings', { ...ON, folders: ['d'], skip: [] })
  const note = (await ask('noteTasksList', {})).notes[0]!
  await ask('noteTasksTick', { box: note.tasks[1]!.ref, line: 5, version: note.version })
  const ticked = (await ask('noteTasksList', {})).ticked!
  expect(ticked.map(({ title, byHand }) => [title, !!byHand])).toEqual([
    ['By hand', true], ['Done', false], ['Step', false], ['All done', false], ['Guide', false], ['Undated', false],
  ])
  expect(await ask('noteTasksUntick', ticked[3]!)).toBe(true)
  expect(read('d/2026-12-27.md')).toBe('- [ ] All done')
})

test('a box ticked elsewhere can be opened from its line, and one opened elsewhere is not listed as ticked', async () => {
  put('d/a.md', '- [ ] Parent\n\t- [x] Step')
  await save(['d'])
  const note = (await ask('noteTasksList', {})).notes[0]!
  expect(await ask('noteTasksUntick', { box: note.tasks[0]!.children[0]!.ref, line: 2, version: note.version })).toBe(true)
  expect(read('d/a.md')).toBe('- [ ] Parent\n\t- [ ] Step')
  const now = (await ask('noteTasksList', {})).notes[0]!
  await ask('noteTasksTick', { box: now.tasks[0]!.ref, line: 1, version: now.version })
  put('d/a.md', '- [ ] Parent\n\t- [ ] Step')
  expect((await ask('noteTasksList', {})).ticked).toEqual([])
  writeFileSync(join(ws, 'note-tasks/ticked.json'), 'broken')
  expect((await ask('noteTasksList', {})).ticked).toEqual([])
})

test('everywhere is not the home folder', () => {
  const all = { enabled: true, everywhere: true, folders: ['notes'], skip: [] }
  expect(foldersOf(all, '/home/me/notes', '/home/me')).toEqual(['.'])
  expect(() => foldersOf(all, '/home/me', '/home/me')).toThrow()
  expect(foldersOf({ ...all, everywhere: false }, '/home/me', '/home/me')).toEqual(['notes'])
})

test('hidden tasks are marked, also once they are in the note of the week, until shown again', async () => {
  put('d/2026-12-24.md', '- [ ] A\n- [ ] A\n- [ ] B')
  await save(['d'])
  const hidden = async () => (await ask('noteTasksList', {})).notes.flatMap(note => note.tasks).filter(task => task.hidden).map(task => task.title)
  const [a, , b] = refs('d/2026-12-24.md', 'A', 'B')
  await Promise.all([ask('noteTasksHide', { boxes: [a!], hidden: true }), ask('noteTasksHide', { boxes: [b!], hidden: true })])
  // Nothing tells the two apart, and either is as unwanted
  expect(await hidden()).toEqual(['A', 'A', 'B'])
  expect(read('d/2026-12-24.md')).toBe('- [ ] A\n- [ ] A\n- [ ] B')
  put('d/2026-12-24.md', '')
  put('d/2026-W52.md', '- [ ] B\n- [ ] C')
  expect(await hidden()).toEqual(['B'])
  await ask('noteTasksHide', { boxes: refs('d/2026-W52.md', 'B'), hidden: false })
  expect(await hidden()).toEqual([])
})

test('in chosen folders every note counts, anywhere else only those of a day', async () => {
  put('d/2026-12-28.md', '- [ ] A')
  put('d/todo.md', '- [ ] B\n- [x] C')
  await save(['d'])
  const chosen = await ask('noteTasksList', {})
  expect(chosen.notes.map(note => [note.file, note.chosen])).toEqual([['/d/2026-12-28.md', true], ['/d/todo.md', true]])
  expect(chosen.ticked!.map(({ title, chosen }) => [title, chosen])).toEqual([['C', true]])
  expect([...chosen.notes, ...chosen.ticked!].map(({ changed }) => typeof changed)).toEqual(['undefined', 'number', 'number'])
  // What an earlier version saved does no harm
  writeFileSync(join(ws, 'note-tasks/settings.json'), JSON.stringify({ enabled: true, everywhere: true, folders: ['d'], skip: [], follow: ['d'] }))
  const everywhere = await ask('noteTasksList', {})
  expect(everywhere.notes.map(note => note.chosen)).toEqual([undefined, undefined])
  expect(everywhere.ticked).toEqual([])
  expect(await ask('noteTasksSettings', {})).toEqual({ enabled: true, everywhere: true, folders: ['d'], skip: [], follow: [] })
})

test('an app of before 1.7.2 gets the list it cannot do without, and it is not saved', async () => {
  expect((await save(['d'])).follow).toEqual([])
  expect((await ask('noteTasksSettings', {})).follow).toEqual([])
  expect(JSON.parse(readFileSync(join(ws, 'note-tasks/settings.json'), 'utf8'))).not.toHaveProperty('follow')
})

test('a note with a day and a name is one big task, with all its steps until they are done', async () => {
  put('d/2026-12-21-new-shop.md', '---\ntitle: "Open: a shop"\n---\n# Other\n\n## Steps\n- [x] One\n- [ ] Two\n- [ ] Three')
  put('d/2026-12-22-plain.md', '# A **heading** #\n- [ ] Step')
  put('d/2026-12-23-nameless.md', '- [ ] Step')
  put('d/2026-12-21.md', '- [x] Done\n- [ ] Task')
  await save(['d'])
  const list = await ask('noteTasksList', {})
  const of = (name: string) => list.notes.find(note => note.file.endsWith(name))!
  expect([of('shop.md').big!.title, of('plain.md').big!.title, of('nameless.md').big!.title]).toEqual(['Open: a shop', 'A heading', 'nameless'])
  expect(of('shop.md').big!.changed).toBeGreaterThan(0)
  expect(of('shop.md').tasks.map(task => [task.title, task.done])).toEqual([['One', true], ['Two', false], ['Three', false]])
  expect([of('21.md').big, of('21.md').tasks.map(task => task.title)]).toEqual([undefined, ['Task']])
  // Its finished steps are not listed twice
  expect(list.ticked!.map(({ title }) => title)).toEqual(['Done'])
  put('d/2026-12-21-new-shop.md', '# Shop\n- [x] One\n- [x] Two')
  const after = await ask('noteTasksList', {})
  expect(after.notes.some(note => note.file.endsWith('shop.md'))).toBe(false)
  expect(after.ticked!.filter(task => task.big).map(({ title, big }) => [big!.title, title])).toEqual([['Shop', 'One'], ['Shop', 'Two']])
})

test('a chosen folder with very many ticked boxes does not leave out those of another', async () => {
  put('daily/2026-12-28.md', Array.from({ length: 400 }, (_, i) => `- [x] ${i}`).join('\n'))
  put('inbox/todo.md', '- [x] Undated')
  await save(['daily', 'inbox'])
  const { ticked } = await ask('noteTasksList', {})
  expect([ticked!.length, ticked!.at(-1)!.title]).toEqual([301, 'Undated'])
})

test('many old ticks in notes of a day leave out neither a note without a date nor a plan', async () => {
  for (let i = 10; i < 28; i++) put(`d/2026-01-${i}.md`, Array.from({ length: 20 }, (_, n) => `- [x] ${i}-${n}`).join('\n'))
  put('d/todo.md', '- [x] Undated')
  // From before those, but only now finished
  put('d/2025-06-01-shop.md', '- [x] Plan')
  await save(['d'])
  const { ticked } = await ask('noteTasksList', {})
  expect([ticked!.length, ...ticked!.slice(-2).map(({ title }) => title)]).toEqual([302, 'Plan', 'Undated'])
})

test('the plan worked on last comes first when there are too many ticks', async () => {
  put('d/2025-06-01-now.md', '- [x] Now')
  put('d/2026-01-01-long-ago.md', Array.from({ length: 400 }, (_, n) => `- [x] ${n}`).join('\n'))
  utimesSync(join(root, 'd/2026-01-01-long-ago.md'), 1, 1)
  await save(['d'])
  expect((await ask('noteTasksList', {})).ticked![0]!.title).toBe('Now')
})

test('looking for boxes goes through the notes once, however many are looked for', () => {
  let read = 0
  const boxes = boxesIn('/a.md', Array.from({ length: 1000 }, (_, i) => `- [ ] ${i}`).join('\n'))
  const notes = new Map([['/a.md', boxes]])
  const values = notes.values.bind(notes)
  notes.values = () => { read++; return values() }
  expect(boxes.every(box => findBoxes(box.ref, notes)[0] === box)).toBe(true)
  expect(read).toBe(1)
})
