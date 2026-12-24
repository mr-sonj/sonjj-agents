import { describe, expect, it } from 'bun:test'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseMessageList, projectOf, readCases, rescoreAt, routerInputOf, scoreCase, summarize, type CaseResult } from '../auto-working-directory-eval.ts'

const candidates = [
  { key: 'work/acme', path: '/r/work/acme', description: '', aliases: [] },
  { key: 'work/acme/site', path: '/r/work/acme/site', description: '', aliases: [] },
  { key: 'notes', path: '/r/notes', description: '', aliases: [] },
]

describe('projectOf', () => {
  it('is the root for the root and for folders outside every project', () => {
    expect(projectOf('/r', '/r', candidates)).toBe('(root)')
    expect(projectOf('/r/misc', '/r', candidates)).toBe('(root)')
  })
  it('is the deepest project holding the folder, so a task folder counts as its project', () => {
    expect(projectOf('/r/work/acme/260101-task', '/r', candidates)).toBe('work/acme')
    expect(projectOf('/r/work/acme/site/x', '/r', candidates)).toBe('work/acme/site')
  })
})

describe('routerInputOf', () => {
  it("passes a case's recent chats unless told not to", () => {
    const recent = [{ title: 'Prices', folder: 'work/acme', ago: '3h' }]
    const item = { id: 'a', message: 'carry on', expect: 'work/acme', recent }
    expect(routerInputOf(item, '/r', true)).toMatchObject({ root: '/r', workingDirectory: '/r', message: 'carry on', sessionId: 'eval-a', recentChats: recent })
    expect(routerInputOf(item, '/r', false).recentChats).toBeUndefined()
  })
})

describe('scoreCase', () => {
  it('tells a wrong folder from staying at the root and from moving when it should stay', () => {
    expect(scoreCase('notes', undefined, 'notes')).toBe('right')
    expect(scoreCase('notes', ['work/acme'], 'work/acme')).toBe('right')
    expect(scoreCase('notes', undefined, 'work/acme')).toBe('wrong_folder')
    expect(scoreCase('notes', undefined, '(root)')).toBe('missed')
    expect(scoreCase('(root)', undefined, 'notes')).toBe('false_move')
    expect(scoreCase('work/acme', undefined, 'work/acme/site')).toBe('nested')
    expect(scoreCase('work/acme/site', undefined, 'work/acme')).toBe('nested')
    expect(scoreCase('work/acme', undefined, 'work/acmeX')).toBe('wrong_folder')
  })
})

describe('summarize', () => {
  const result = (expect: string, got: string, outcome: CaseResult['outcome'], ms: number, kind = 'folder'): CaseResult =>
    ({ id: `${expect}-${got}-${ms}`, message: 'm', expect, got, gotFolder: got, outcome, kind, ms })

  it('counts outcomes, kinds, confusion pairs and the weakest folders', () => {
    const summary = summarize([
      result('notes', 'notes', 'right', 10),
      result('notes', 'work/acme', 'wrong_folder', 20),
      result('notes', 'work/acme', 'wrong_folder', 30, 'confuser'),
      result('work/acme', '(root)', 'missed', 40),
      result('(root)', '(root)', 'right', 50, 'root'),
    ])
    expect(summary.right).toBe(2)
    expect(summary.accuracy).toBeCloseTo(0.4)
    expect(summary.outcomes).toEqual({ right: 2, nested: 0, wrong_folder: 2, missed: 1, false_move: 0 })
    expect(summary.byKind.confuser).toEqual({ total: 1, right: 0 })
    expect(summary.confusions[0]).toEqual({ expect: 'notes', got: 'work/acme', count: 2 })
    expect(summary.folders.map(folder => folder.key)).toEqual(['work/acme', 'notes'])
    expect(summary.latency.max).toBe(50)
  })
})

describe('parseMessageList', () => {
  it('reads a JSON array of strings, fenced or not, and nothing else', () => {
    expect(parseMessageList('```json\n["a", " b ", "", 3]\n```')).toEqual(['a', 'b'])
    expect(parseMessageList('Here: ["x"]')).toEqual(['x'])
    expect(parseMessageList('no list')).toEqual([])
    expect(parseMessageList('[not json]')).toEqual([])
    expect(parseMessageList(null)).toEqual([])
  })
})

describe('readCases', () => {
  it('reads one case per line, skips blank and // lines, and needs message and expect', () => {
    const dir = mkdtempSync(join(tmpdir(), 'awd-eval-'))
    try {
      mkdirSync(dir, { recursive: true })
      const file = join(dir, 'cases.jsonl')
      writeFileSync(file, '// comment\n{"message":"hi","expect":"(root)"}\n\n{"id":"x","message":"fix it","expect":"notes"}\n')
      expect(readCases(file)).toEqual([
        { id: 'case#1', message: 'hi', expect: '(root)' },
        { id: 'x', message: 'fix it', expect: 'notes' },
      ])
      writeFileSync(file, '{"message":"no label"}\n')
      expect(() => readCases(file)).toThrow('needs message and expect')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('rescoreAt', () => {
  const base = { message: 'm', ms: 1, gotFolder: '' }
  const results: CaseResult[] = [
    // Routed at 0.8 to the right folder
    { ...base, id: 'a', expect: 'notes', got: 'notes', gotFolder: 'notes', picked: 'notes', confidence: 0.8, reason: 'model', outcome: 'right' },
    // Kept at the root at 0.6, the pick was wrong
    { ...base, id: 'b', expect: 'notes', got: '(root)', picked: 'work/acme', confidence: 0.6, reason: 'model', rule: 'below_threshold', outcome: 'missed' },
    // Named folder at 0.55, kept by a 0.7 threshold for unnamed only
    { ...base, id: 'c', expect: 'work/acme', got: 'work/acme', gotFolder: 'work/acme/260101-x', picked: 'work/acme', named: true, confidence: 0.55, reason: 'name', outcome: 'right' },
    // A path: never re-judged
    { ...base, id: 'd', expect: 'notes', got: 'notes', reason: 'path', outcome: 'right' },
  ]

  it('moves a pick at or above the threshold and keeps the rest at the root', () => {
    expect(rescoreAt(results, 0.5).map(r => [r.id, r.got, r.outcome])).toEqual([['a', 'notes', 'right'], ['b', 'work/acme', 'wrong_folder'], ['c', 'work/acme', 'right'], ['d', 'notes', 'right']])
    expect(rescoreAt(results, 0.9).map(r => [r.id, r.got, r.outcome])).toEqual([['a', '(root)', 'missed'], ['b', '(root)', 'missed'], ['c', 'work/acme', 'right'], ['d', 'notes', 'right']])
  })

  it('keeps the task folder of a route that still moves', () => {
    expect(rescoreAt(results, 0.5).find(r => r.id === 'c')!.gotFolder).toBe('work/acme/260101-x')
  })
})
