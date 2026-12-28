import { expect, test } from 'bun:test'
import { createStore } from 'jotai'
import type { NoteTask } from '@craft-agent/shared/sonjj/note-tasks/types'
import { filesShownAtom, listTabAtom } from '../files/list-tab'
import { arrange, countToDo, groupsOf, groupTicked } from './arrange'
import { noteHeading } from './headings'
import { afterError } from './after-error'
import { chosenRefs, defaultChoice, messageFor, progressOf, toggled } from './message'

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
  const known = { settings: { enabled: true, everywhere: true, folders: [], skip: [], follow: [] }, list: null, error: null }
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

test('a followed note is among those of these days, whatever its name', () => {
  const note = (file: string, followed?: true) => ({ file, path: file, version: '', tasks: [box('A', [])], ...(followed && { followed }) })
  const seen = arrange([note('/todo.md', true), note('/cases/b.md', true), note('/2026-01-01.md', true), note('/2026-12-28.md'), note('/guide.md')], '2026-12-28')
  expect(seen.recent.map(({ file }) => file)).toEqual(['/2026-12-28.md', '/2026-01-01.md', '/todo.md', '/cases/b.md'])
  expect([seen.others.map(({ file }) => file), seen.older]).toEqual([['/guide.md'], []])
  expect(countToDo(seen.recent)).toBe(4)
})

test('what is ticked: the last five by hand, then the rest by note, newest first', () => {
  const ticked = (file: string, line: number, byHand?: true) => ({ box: { file, text: `${line}`, parents: [] }, title: `${line}`, line, version: '', path: file, ...(byHand && { byHand }) })
  const all = [
    ...[9, 3, 5, 1, 7, 2].map(line => ticked('/2026-12-27.md', line, true)),
    ticked('/todo.md', 1), ticked('/2026-12-28.md', 4), ticked('/2026-12-27.md', 8),
  ]
  const { latest, notes } = groupTicked(all)
  expect(latest.map(task => task.line)).toEqual([9, 3, 5, 1, 7])
  expect(notes.map(note => [note.file, note.tasks.map(task => task.line)])).toEqual([['/2026-12-28.md', [4]], ['/2026-12-27.md', [2, 8]], ['/todo.md', [1]]])
})
