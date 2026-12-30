import { expect, test } from 'bun:test'
import { compareNotes, isBigTask, noteDate } from './note-date'

test('dates and ISO weeks from file names', () => {
  expect(noteDate('2026-12-24.md')).toEqual({ day: '2026-12-24', rest: '' })
  expect(noteDate('2026-12-24-support.md')).toEqual({ day: '2026-12-24', rest: 'support' })
  expect(noteDate('2026-W52.md')).toEqual({ week: 52, from: '2026-12-21', to: '2026-12-27', rest: '' })
  expect(noteDate('2026-W01.md')).toEqual({ week: 1, from: '2025-12-29', to: '2026-01-04', rest: '' })
  for (const name of ['MAP.md', '2026-13-40.md', '2026-W60.md', '2025-W53.md', '261224-x.md']) expect(noteDate(name)).toBeNull()
})

test('newest first, a week by its last day, undated last by change', () => {
  const files = ['/a/MAP.md', '/d/2026-12-24.md', '/w/2026-W52.md', '/d/2026-12-28.md', '/a/OLD.md']
  const changed: Record<string, number> = { '/a/MAP.md': 9, '/a/OLD.md': 1 }
  expect(files.map(file => ({ file, changed: changed[file] ?? 0 })).sort(compareNotes).map(note => note.file))
    .toEqual(['/d/2026-12-28.md', '/w/2026-W52.md', '/d/2026-12-24.md', '/a/MAP.md', '/a/OLD.md'])
})

test('a day with a name is one big task, not a week or a day with its weekday', () => {
  for (const name of ['2026-12-21-new-shop.md', '2026-12-28 Monday planning.md', '2026-12-28-t2-launch.md', '2026-12-28 T9.md']) expect([name, isBigTask(`/d/${name}`)]).toEqual([name, true])
  for (const name of ['2026-12-28.md', '2026-12-28 Monday.md', '2026-12-28-mon.md', '2026-12-28 Thứ Hai.md', '2026-12-28-thu-hai.md', '2026-12-28 月曜日.md', '2026-12-28 T2.md', '2026-12-28-th-2.md', '2026-12-28 Thứ 2.md', '2026-12-27 CN.md', '2026-12-29 Tues.md', '2026-W52-review.md', 'MAP.md']) {
    expect([name, isBigTask(`/d/${name}`)]).toEqual([name, false])
  }
})
