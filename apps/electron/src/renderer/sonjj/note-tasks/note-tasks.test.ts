import { expect, test } from 'bun:test'
import { createStore } from 'jotai'
import type { NoteTask } from '@craft-agent/shared/sonjj/note-tasks/types'
import { filesShownAtom, listTabAtom } from '../files/list-tab'
import { arrange, byFolder, byTime, countToDo, currentSteps, folderNameOf, groupsOf } from './arrange'
import { noteHeading } from './headings'
import { afterError } from './after-error'
import { shortList } from './to-do'
import { chatsIn, chatsOf, chosenRefs, defaultChoice, messageFor, progressOf, toggled } from './message'

const words: Record<string, string> = { today: 'Today', yesterday: 'Yesterday' }
const t = (key: string, values: Record<string, unknown> = {}) => {
  const name = key.split('.').at(-1)!
  return name === 'week' ? `Week ${values.week}` : words[name] ?? name
}

test('headings', () => {
  const heading = (file: string) => noteHeading(file, '2026-12-28', 'en', t)
  expect(heading('/d/2026-12-28.md')).toEqual({ title: 'Today · Dec 28', detail: '' })
  expect(heading('/d/2026-12-27.md').title).toBe('Yesterday · Dec 27')
  expect(heading('/d/2026-12-24-support.md')).toEqual({ title: 'Thursday · Dec 24', detail: 'support' })
  expect(heading('/d/2025-12-24.md').title).toBe('Wednesday · Dec 24, 2025')
  expect(heading('/w/2026-W52.md').title).toBe('Week 52 · Dec 21 – Dec 27')
  expect(heading('/05/ugener.com/MAP.md')).toEqual({ title: 'MAP', detail: '05/ugener.com' })
})

test('leaving the files or the tasks shows the chats', () => {
  const store = createStore()
  store.set(listTabAtom, 'tasks')
  expect(store.get(filesShownAtom)).toBe(false)
  store.set(filesShownAtom, false)
  expect(store.get(listTabAtom)).toBe('chats')
  store.set(filesShownAtom, true)
  expect(store.get(listTabAtom)).toBe('files')
})

const box = (title: string, parents: string[], more: Partial<NoteTask> = {}): NoteTask =>
  ({ ref: { file: '/d/2026-12-28.md', text: title, parents }, title, line: 1, done: false, details: '', headings: [], children: [], ...more })
const grandchild = box('Cháu', ['**Cha**', 'Một'])
const child = box('Một', ['**Cha**'], { children: [grandchild] })
const finished = box('Hai', ['**Cha**'], { done: true })
const taken = box('Ba', ['**Cha**'], { sessionId: 's' })
const parent = box('Cha', [], { details: 'Chi tiết', children: [child, finished, taken] })
const say = { partOf: 'Thuộc', done: 'đã xong', from: 'Từ' }

test('the message holds what was chosen, and no path unless given', () => {
  expect(messageFor(parent, defaultChoice(parent), say)).toBe('Cha\n\n- Một\n  - Cháu\n- Hai (đã xong)\n\nChi tiết\n\nTừ: 2026-12-28')
  expect(messageFor(child, defaultChoice(child), say)).toBe('Một\nThuộc: Cha\n\n- Cháu\n\nTừ: 2026-12-28')
  expect(messageFor(parent, { boxes: new Set(), details: false }, say)).toBe('Cha\n\n- Hai (đã xong)\n\nTừ: 2026-12-28')
})

test('what is written under a chosen box goes along', () => {
  const task = box('Cha', [], { children: [box('Một', ['Cha'], { details: 'dòng 1\ndòng 2' })] })
  expect(messageFor(task, defaultChoice(task), say)).toBe('Cha\n\n- Một\n  dòng 1\n  dòng 2\n\nTừ: 2026-12-28')
})

test('only open boxes that were chosen are linked', () => {
  const texts = (chosen: Parameters<typeof chosenRefs>[1]) => chosenRefs(parent, chosen).map(ref => ref.text)
  expect(texts(defaultChoice(parent))).toEqual(['Cha', 'Một', 'Cháu'])
  expect(texts({ boxes: new Set(), details: false })).toEqual(['Cha'])
})

test('leaving a box out leaves out those below; taking one takes those above', () => {
  const without = toggled(parent, new Set([child, grandchild]), child)
  expect([...without]).toEqual([])
  expect([...toggled(parent, without, grandchild)].map(box => box.title).sort()).toEqual(['Cháu', 'Một'])
})

test('a failed request keeps the tasks on screen, an old server has none', () => {
  const known = { settings: { enabled: true, everywhere: true, folders: [], skip: [] }, list: null, error: null }
  expect(afterError(known, new Error('Not connected'))).toEqual({ ...known, error: 'Not connected' })
  expect(afterError(known, new Error('Unknown file operation: noteTasksSettings'))).toEqual({ settings: null, list: null, error: null })
})

test('the message says where the task is from, with a path only when given', () => {
  const task = box('Export CSV.', [], { ref: { file: '/p/roadmap.md', text: 'Export CSV.', parents: [] }, headings: ['Roadmap', 'Gate 2'] })
  expect(messageFor(task, defaultChoice(task), say)).toBe('Export CSV.\n\nTừ: roadmap › Gate 2')
  expect(messageFor(task, defaultChoice(task), say, '/n/p/roadmap.md')).toBe('Export CSV.\n\nTừ: roadmap › Gate 2 (/n/p/roadmap.md)')
})

test('a heading as a task: its boxes, and none for the heading itself', () => {
  const at = (title: string, ...headings: string[]) => box(title, [], { ref: { file: '/p/map.md', text: title, parents: [] }, headings })
  const note = { file: '/p/map.md', path: '/n/p/map.md', version: '', tasks: [at('A', 'Map'), at('B', 'Map', 'Một'), at('C', 'Map', 'Một', 'Sâu'), at('D', 'Map', 'Một')] }
  const groups = groupsOf(note)
  expect(groups.map(({ title, children }) => [title, children.map(({ title }) => title)])).toEqual([['map', ['A']], ['Một', ['B', 'D']], ['Một › Sâu', ['C']]])
  const [, one, deep] = groups
  expect(chosenRefs(one!, defaultChoice(one!)).map(ref => ref.text)).toEqual(['B', 'D'])
  expect(chosenRefs(one!, { boxes: new Set([one!.children[1]!]), details: false }).map(ref => ref.text)).toEqual(['D'])
  expect(messageFor(one!, defaultChoice(one!), say)).toBe('Một\n\n- B\n- D\n\nTừ: map')
  expect(messageFor(deep!, defaultChoice(deep!), say)).toBe('Một › Sâu\n\n- C\n\nTừ: map')
  expect([...toggled(one!, new Set(), one!.children[0]!)].map(({ title }) => title)).toEqual(['B'])
})

test('progress counts every box below', () => {
  expect(progressOf(parent)).toEqual({ done: 1, all: 4 })
  expect(progressOf(finished)).toBeNull()
})

test('recent days first, then other notes, older ones and what is hidden', () => {
  const note = (file: string, ...tasks: NoteTask[]) => ({ file, path: file, version: '', tasks: tasks.length ? tasks : [box('A', [])] })
  const seen = arrange([
    note('/2026-12-28.md', box('A', []), box('B', [], { hidden: true }), box('C', [], { sessionId: 's' }), box('D', [], { done: true, children: [box('E', ['D'])] })),
    note('/2026-W51.md'), note('/2026-12-14.md'), note('/2026-12-13.md'), note('/2026-W50.md', box('H', [], { hidden: true })), note('/map.md'),
  ], '2026-12-28')
  const files = (notes: { file: string }[]) => notes.map(({ file }) => file)
  expect(files(seen.recent)).toEqual(['/2026-12-28.md', '/2026-W51.md', '/2026-12-14.md'])
  expect(seen.recent[0]!.tasks.map(task => task.title)).toEqual(['A', 'C', 'D'])
  expect([files(seen.older), files(seen.others), files(seen.hidden)]).toEqual([['/2026-12-13.md'], ['/map.md'], ['/2026-12-28.md', '/2026-W50.md']])
  // Without what has a session, is done, or waits elsewhere
  expect(countToDo(seen.recent)).toBe(3)
})

test('in a chosen folder whatever is open is to do, without a date or from long ago', () => {
  const note = (file: string, chosen?: true) => ({ file, path: file, version: '', tasks: [box('A', [])], ...(chosen && { chosen }) })
  const seen = arrange([note('/todo.md', true), note('/cases/b.md', true), note('/2026-01-01.md', true), note('/2026-12-28.md', true), note('/guide.md')], '2026-12-28')
  expect(seen.recent.map(({ file }) => file)).toEqual(['/2026-12-28.md', '/2026-01-01.md', '/todo.md', '/cases/b.md'])
  expect([seen.others.map(({ file }) => file), seen.older]).toEqual([['/guide.md'], []])
  expect(countToDo(seen.recent)).toBe(4)
})

test('a big task counts once, stays as long as its note is written to, and shows its next step', () => {
  const steps = [box('One', [], { done: true }), box('Two', []), box('Three', [], { sessionId: 's' }), box('Four', [])]
  const big = (file: string, day: string, tasks = steps) => ({ file, path: file, version: '', big: { title: file, changed: Date.parse(day) }, tasks })
  const fresh = big('/2026-10-01-shop.md', '2026-12-20')
  const seen = arrange([fresh, big('/2026-12-20-idea.md', '2026-12-01'), big('/2026-11-01-site.md', '2026-12-27'), { file: '/2026-12-20.md', path: '', version: '', tasks: [box('A', [])] }], '2026-12-28')
  expect(seen.recent.map(note => note.file)).toEqual(['/2026-12-20.md', '/2026-11-01-site.md', '/2026-10-01-shop.md'])
  expect(seen.older.map(note => note.file)).toEqual(['/2026-12-20-idea.md'])
  expect(currentSteps(fresh).map(task => task.title)).toEqual(['Two', 'Three'])
  // One of its steps is being worked on
  expect(countToDo([fresh])).toBe(0)
  const waiting = big('/2026-10-01-shop.md', '2026-12-20', [steps[0]!, steps[1]!, steps[3]!])
  expect(countToDo([waiting])).toBe(1)
  // All of it at once takes choosing: at first it is the next step
  const [job] = groupsOf(waiting)
  expect(chosenRefs(job!, defaultChoice(job!)).map(ref => ref.text)).toEqual(['Two'])
  expect(chosenRefs(job!, { boxes: new Set(waiting.tasks), details: false }).map(ref => ref.text)).toEqual(['Two', 'Four'])
})

test('each chosen folder has a list of its own, also when nothing is to do in it', () => {
  const note = (file: string) => ({ file, path: file, version: '', tasks: [box('A', [])] })
  const of = (files: string[], folders: string[]) => {
    const lists = byFolder({ recent: files.map(note), ticked: [], hidden: [] }, folders)
    return [lists.map(({ name, recent }) => [name, recent.map(({ file }) => file)]), files.filter(file => !folderNameOf(folders)(file))]
  }
  expect(of(['/daily/a.md', '/daily/weekly/b.md', '/inbox/c.md', '/inbox-2/d.md'], ['inbox', 'daily', 'empty', 'daily/weekly']))
    .toEqual([[['inbox', ['/inbox/c.md']], ['daily', ['/daily/a.md']], ['empty', []], ['weekly', ['/daily/weekly/b.md']]], ['/inbox-2/d.md']])
  // The same name twice says little
  expect(of(['/a/notes/x.md', '/y.md'], ['a/notes', 'b/notes', '.'])).toEqual([[['a/notes', ['/a/notes/x.md']], ['b/notes', []], ['.', ['/y.md']]], []])
  expect(of(['/daily/a.md'], [])).toEqual([[], ['/daily/a.md']])
})

test('what is done or hidden is with its folder too', () => {
  const ticked = ['/daily/a.md', '/inbox/b.md', '/gone/c.md'].map(file => ({ box: { file, text: 'A', parents: [] }, title: file, line: 1, version: '', path: file }))
  const hidden = [{ file: '/inbox/d.md', path: '', version: '', tasks: [box('A', [], { hidden: true })] }]
  const folders = byFolder({ recent: [], ticked, hidden }, ['daily', 'inbox'])
  expect(folders.map(({ ticked, hidden }) => [ticked.map(({ title }) => title), hidden.length])).toEqual([[['/daily/a.md'], 0], [['/inbox/b.md'], 1]])
})

test('a cancelled chat is watched too: opened again, it takes its box back', () => {
  const over = box('Bốn', [], { lastChat: { sessionId: 'over', status: 'cancelled' }, children: [taken] })
  expect(chatsIn([over, finished])).toEqual(['over', 's'])
})

test('all folders together: newest first, whatever kind of note, and what was ticked in the list on top', () => {
  const at = (day: string) => Date.parse(`${day}T12:00:00Z`)
  const more = (file: string) => file.includes('plan') ? { big: { title: 'Plan', changed: at('2026-12-26') } } : file.includes('ideas') ? { changed: at('2026-12-29') } : {}
  const files = ['/daily/2026-12-28.md', '/daily/2026-12-24.md', '/inbox/2026-11-01-plan.md', '/inbox/ideas.md']
  const notes = files.map(file => ({ file, path: file, version: '', tasks: [], ...more(file) }))
  const ticked = ['/daily/2026-12-01.md', ...files].map((file, i) => ({ box: { file, text: 'A', parents: [] }, title: file, line: 1, version: '', path: file, ...more(file), ...(i === 0 && { byHand: true as const }) }))
  const sorted = ['/inbox/ideas.md', '/daily/2026-12-28.md', '/inbox/2026-11-01-plan.md', '/daily/2026-12-24.md']
  const all = byTime({ recent: notes, ticked, hidden: notes })
  expect([all.recent, all.hidden].map(of => of.map(({ file }) => file))).toEqual([sorted, sorted])
  expect(all.ticked.map(({ title }) => title)).toEqual(['/daily/2026-12-01.md', ...sorted])
})

test('the chats of what is listed as done are watched too, for one that is deleted', () => {
  const ticked = { box: finished.ref, title: 'Hai', line: 1, version: '', path: '' }
  const list = { more: false, missingFolders: [], notTicked: [], notes: [{ file: '/a.md', path: '', version: '', tasks: [taken] }] }
  expect(chatsOf({ ...list, ticked: [{ ...ticked, sessionId: 'done' }, { ...ticked, lastChat: { sessionId: 'over' } }, ticked] })).toEqual(['s', 'done', 'over'])
  expect(chatsOf(list)).toEqual(['s'])
})

test('the sidebar has the first tasks, the next step of a big one, and says how many are left out', () => {
  const note = (file: string, tasks: NoteTask[], big?: { title: string; changed: number }) => ({ file, path: file, version: '', tasks, big })
  const notes = [
    note('/a/2026-12-28.md', [box('Một', []), box('Hai', [], { sessionId: 's' })]),
    note('/a/2026-12-21-shop.md', [box('Bước 1', []), box('Bước 2', [])], { title: 'shop', changed: 0 }),
    note('/a/2026-12-27.md', [box('Ba', [])]),
  ]
  const shown = (most: number) => {
    const { rows, more } = shortList(notes, most)
    return [...rows.map(row => row.task.title), more]
  }
  expect(shown(3)).toEqual(['Một', 'Hai', 'Bước 1', 1])
  expect(shown(9)).toEqual(['Một', 'Hai', 'Bước 1', 'Ba', 0])
})
