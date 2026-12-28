import { expect, test } from 'bun:test'
import type { BoxRef } from '@craft-agent/shared/sonjj/note-tasks/types'
import { allBoxes, boxesIn, findBoxes, tickLines } from './boxes'

const MISSION = [
  '- [ ] 🔥 **Báo giá** gói 9.9$ <!-- mission:bao-gia --> <!-- rank:0 -->',
  '\t> [!todo]- Chi tiết',
  '\t> **Cần làm**',
  '\t> 1. Đo conversion',
  '',
  '\t- [ ] Con một',
  '\t\t- [x] Cháu',
  '    - [ ] Con hai',
  '***',
  '- [x] Xong rồi',
].join('\n')

test('nesting, title, key and details', () => {
  const [first, second] = boxesIn('/d/2026-12-28.md', MISSION)
  expect(first).toMatchObject({ title: '🔥 Báo giá gói 9.9$', line: 1, done: false, details: '**Cần làm**\n1. Đo conversion' })
  expect(first!.ref).toEqual({ file: '/d/2026-12-28.md', text: '🔥 **Báo giá** gói 9.9$', parents: [], key: 'mission:bao-gia' })
  expect(first!.children.map(child => child.title)).toEqual(['Con một', 'Con hai'])
  expect(first!.children[0]!.children[0]).toMatchObject({ title: 'Cháu', done: true, ref: { parents: ['🔥 **Báo giá** gói 9.9$', 'Con một'] } })
  expect(second).toMatchObject({ title: 'Xong rồi', done: true, children: [], details: '' })
})

test('rank alone is no key, a block id is', () => {
  expect(boxesIn('/a.md', '- [ ] A <!-- rank:0 -->')[0]!.ref.key).toBeUndefined()
  expect(boxesIn('/a.md', '- [ ] A ^x1')[0]!.ref).toMatchObject({ text: 'A', key: '^x1' })
})

test('links read as what they show', () => {
  expect(boxesIn('/a.md', '- [ ] Xem [[2026-x|ghi chú]], [web](https://a.b) và `code`')[0]!.title).toBe('Xem ghi chú, web và code')
})

test('not boxes: quotes, code at any depth, properties, nothing written', () => {
  expect(boxesIn('/a.md', '---\nx: |\n  - [ ] no\n---\n> - [ ] no\n```\n- [ ] no\n```\n- [ ] \n')).toEqual([])
  const [task] = boxesIn('/a.md', '- [ ] A\n\t```\n\t- [ ] in code\n\t```\n')
  expect(task!.children).toEqual([])
  expect(task!.details).toContain('- [ ] in code')
})

test('text that is not further in ends a box', () => {
  const [a, b] = boxesIn('/a.md', '- [ ] A\nđoạn văn\n    thụt vào\n- [ ] B')
  expect([a!.details, b!.title]).toEqual(['', 'B'])
})

test('numbered lists, CRLF and a byte order mark', () => {
  expect(boxesIn('/a.md', '\uFEFF1. [ ] A\r\n2) [ ] B\r\n').map(box => box.ref.text)).toEqual(['A', 'B'])
})

test('however much space there is around the brackets, and lists that start within a list', () => {
  const text = '-  [ ] A\n-\t[ ]\tB\n1.   [X]  C\n- - [ ] D\n-     [ ] code'
  expect(boxesIn('/a.md', text).map(box => [box.ref.text, box.done])).toEqual([['A', false], ['B', false], ['C', true], ['D', false]])
  expect(tickLines(text, [1, 2, 3, 4])).toBe('-  [x] A\n-\t[x]\tB\n1.   [X]  C\n- - [x] D\n-     [ ] code')
})

test('a box in progress is open, and ticked like any other', () => {
  const text = '- [ ] A\n  - [/] B\n- [-] C\n- [x] D'
  expect([...allBoxes(boxesIn('/a.md', text))].map(box => box.done)).toEqual([false, false, true, true])
  expect(tickLines(text, [1, 2, 3, 4])).toBe('- [x] A\n  - [x] B\n- [-] C\n- [x] D')
})

const textsOf = (text: string) => [...allBoxes(boxesIn('/a.md', text))].map(box => box.ref.text)

test('not boxes: what a comment over several lines holds, code that starts next to a bullet', () => {
  expect(textsOf('<!--\n- [ ] no\n\n- [ ] no\n-->\n- [ ] A\n<!-- one line -->\n- [ ] B')).toEqual(['A', 'B'])
  expect(textsOf('- ```\n  - [ ] no\n  ```\n- [ ] A')).toEqual(['A'])
  expect(boxesIn('/a.md', '- [ ] A\n  <!--\n  secret\n  -->\n  said')[0]!.details).toBe('said')
})

test('code or a comment that nothing ends hides no boxes', () => {
  expect(textsOf('- [ ] A\n  ```\n  code\n- [ ] B')).toEqual(['A', 'B'])
  expect(textsOf('<!--\n- [ ] A')).toEqual(['A'])
})

const notes = (files: Record<string, string>) => new Map(Object.entries(files).map(([file, text]) => [file, boxesIn(file, text)]))
const ref = (file: string, text: string, more: Partial<BoxRef> = {}): BoxRef => ({ file, text, parents: [], ...more })
const found = (box: BoxRef, files: Record<string, string>) => findBoxes(box, notes(files)).map(({ ref, line }) => `${ref.file}:${line}`)

test('a key finds every copy, wherever and whatever it now says', () => {
  expect(found(ref('/d.md', 'A', { key: 'mission:a' }), { '/w.md': '- [ ] A mới <!-- mission:a -->', '/x.md': '- [ ] B <!-- mission:a -->' })).toEqual(['/w.md:1', '/x.md:1'])
})

test('a key is for one task: not for its twin of another day, nor for others marked alike', () => {
  const daily = (key: string) => ref('/2026-12-28.md', 'A', { key })
  for (const [mark, key] of [['^check', '^check'], ['<!-- mission:check -->', 'mission:check']] as const) {
    expect(found(daily(key), { '/2026-12-27.md': `- [ ] A ${mark}`, '/2026-12-28.md': `- [ ] A ${mark}` })).toEqual(['/2026-12-28.md:1'])
    expect(found(daily(key), { '/2026-12-27.md': `- [ ] A ${mark}`, '/2026-12-28.md': '' })).toEqual([])
  }
  // A block id is one of its note only
  expect(found(ref('/a.md', 'A', { key: '^x' }), { '/b.md': '- [ ] B ^x' })).toEqual([])
  expect(found(ref('/a.md', 'A', { key: 'mission:a' }), { '/a.md': '- [ ] A <!-- mission:a -->\n- [ ] B <!-- mission:a -->' })).toEqual(['/a.md:1'])
})

test('other comments tell nothing apart', () => {
  for (const comment of ['priority:high', 'rank:0']) expect(boxesIn('/a.md', `- [ ] A <!-- ${comment} -->`)[0]!.ref.key).toBeUndefined()
})

test('both kinds of cards on a board name their task', () => {
  for (const key of ['mission:a', 'kanban-assign:b']) expect(boxesIn('/a.md', `- [ ] A <!-- rank:0 --> <!-- ${key} -->`)[0]!.ref.key).toBe(key)
})

test('without a key: its own file first, then the only one like it', () => {
  expect(found(ref('/d1.md', 'A'), { '/d1.md': '- [ ] A', '/d2.md': '- [ ] A' })).toEqual(['/d1.md:1'])
  expect(found(ref('/gone.md', 'A'), { '/w.md': '- [ ] A' })).toEqual(['/w.md:1'])
})

test('nothing when it could be another box', () => {
  expect(found(ref('/d1.md', 'A'), { '/d1.md': '- [ ] A\n- [ ] A' })).toEqual([])
  expect(found(ref('/gone.md', 'A'), { '/d1.md': '- [x] A', '/d2.md': '- [ ] A' })).toEqual([])
  expect(found(ref('/d1.md', 'A', { parents: ['P'] }), { '/d1.md': '- [ ] A' })).toEqual([])
})

test('ticking changes one character a line', () => {
  expect(tickLines('\uFEFF- [ ] A [ ] b\r\n\t* [ ] C\r\n- [x] D', [1, 2, 3])).toBe('\uFEFF- [x] A [ ] b\r\n\t* [x] C\r\n- [x] D')
})

test('the same task of another day or week is another task', () => {
  const daily = ref('/d/2026-12-24.md', 'Kiểm tra index')
  expect(found(daily, { '/d/2026-12-24.md': '', '/d/2026-12-25.md': '- [ ] Kiểm tra index' })).toEqual([])
  expect(found(daily, { '/w/2026-W51.md': '- [ ] Kiểm tra index' })).toEqual([])
  expect(found(daily, { '/w/2026-W52.md': '- [ ] Kiểm tra index' })).toEqual(['/w/2026-W52.md:1'])
  expect(found(daily, { '/w/2026-W52.md': '- [ ] Kiểm tra index', '/d/2026-12-28.md': '- [ ] Kiểm tra index' })).toEqual(['/w/2026-W52.md:1'])
})

test('the headings a box is under', () => {
  const text = '- [ ] A\n# Kế **hoạch** ##\n## Một\n- [ ] B\n\t- [ ] C\n### Sâu\n- [ ] D\n## Hai\n```\n# no\n```\n#tag\n- [ ] E'
  const boxes = [...allBoxes(boxesIn('/a.md', text))].map(box => [box.title, box.headings.join('/')])
  expect(boxes).toEqual([['A', ''], ['B', 'Kế hoạch/Một'], ['C', 'Kế hoạch/Một'], ['D', 'Kế hoạch/Một/Sâu'], ['E', 'Kế hoạch/Hai']])
})
