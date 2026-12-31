import { describe, expect, test } from 'bun:test'
import { merge3 } from './merge'

const base = 'one\ntwo\nthree\nfour\nfive\n'

describe('merge3', () => {
  test('keeps changes in different places', () =>
    expect(merge3(base, base.replace('one', 'ONE'), base.replace('five', 'FIVE'))).toBe('ONE\ntwo\nthree\nfour\nFIVE\n'))
  test('keeps an added and a removed part', () =>
    expect(merge3(base, `zero\n${base}`, base.replace('four\n', ''))).toBe('zero\none\ntwo\nthree\nfive\n'))
  test('refuses two changes of one line', () => expect(merge3(base, base.replace('two', 'A'), base.replace('two', 'B'))).toBeNull())
  test('refuses two texts added at one place', () => expect(merge3(base, `${base}A\n`, `${base}B\n`)).toBeNull())
  test('refuses a change next to the other', () => expect(merge3(base, base.replace('two', 'A'), base.replace('three', 'B'))).toBeNull())
  test('takes the same change once', () => {
    const both = base.replace('two', 'A')
    expect(merge3(base, both, `${both}six\n`)).toBe(`${both}six\n`)
  })
  test('takes the only change', () => {
    expect(merge3(base, base, 'x')).toBe('x')
    expect(merge3(base, 'x', base)).toBe('x')
  })
  test('keeps CRLF and a missing last line break', () =>
    expect(merge3('a\r\nb\r\nc\r\nd', 'A\r\nb\r\nc\r\nd', 'a\r\nb\r\nc\r\nD')).toBe('A\r\nb\r\nc\r\nD'))
  test('starts from an empty file', () => expect(merge3('', 'a\n', 'b\n')).toBeNull())
})

test('a line one side had before is behind, not different', () => {
  const text = (first: string, last: string) => `one${first}\ntwo\nthree${last}\n`
  const base = text('', '')
  // They have our first save, we have typed on
  expect(merge3(base, text(' a b', ''), text(' a', ' x'))).toBeNull()
  expect(merge3(base, text(' a b', ''), text(' a', ' x'), { ours: [text(' a', '')], theirs: [] })).toBe(text(' a b', ' x'))
  // We have their first save, they have typed on
  expect(merge3(base, text(' a', ' x'), text('', ' x y'), { ours: [], theirs: [text('', ' x')] })).toBe(text(' a', ' x y'))
  expect(merge3(base, text(' a', ''), text(' b', ''), { ours: [text(' c', '')], theirs: [text(' d', '')] })).toBeNull()
})

test('gives up on a long text with too many changes, soon', () => {
  const long = Array.from({ length: 20_000 }, (_, i) => `line ${i}\n`).join('')
  const start = performance.now()
  expect(merge3(long, `${long}end\n`, long.replaceAll('line', '  line'))).toBeNull()
  expect(performance.now() - start).toBeLessThan(2000)
  expect(merge3(long, `${long}end\n`, long.replace('line 5\n', 'LINE 5\n'))).toBe(`${long.replace('line 5\n', 'LINE 5\n')}end\n`)
})
