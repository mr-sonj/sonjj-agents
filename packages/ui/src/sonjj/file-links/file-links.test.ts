import { describe, expect, test } from 'bun:test'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { resolveMarkdownLinkTarget } from '../../components/markdown/link-target'
import { detectLinks, preprocessLinks } from '../../components/markdown/linkify'
import { FileCode, isPicking, NoFileCode } from './FileCode'
import { linkedFile, writtenFile } from './paths'

const paths = (text: string) => detectLinks(text).map(link => link.text)

describe('a path between backticks', () => {
  test.each([
    ['src/app.ts', 'src/app.ts', undefined],
    ['.agents/docs/files.md', '.agents/docs/files.md', undefined],
    ['src/app.ts:12', 'src/app.ts', 12],
    ['src/app.ts:12-30', 'src/app.ts', 12],
    ['src/app.ts:12:5', 'src/app.ts', 12],
    ['src/app.ts#L7', 'src/app.ts', 7],
    ['Dự án/Ghi chú.md', 'Dự án/Ghi chú.md', undefined],
    ['/Volumes/Data/My notes/a.md', '/Volumes/Data/My notes/a.md', undefined],
    ['/Users/you/notes', '/Users/you/notes', undefined],
    ['~/notes', '~/notes', undefined],
    ['package.json', 'package.json', undefined],
    ['logs/console.log', 'logs/console.log', undefined],
    ['文档/说明.md', '文档/说明.md', undefined],
    ['src/components/', 'src/components/', undefined],
    ['Dự án/deep/', 'Dự án/deep/', undefined],
    ['C:\\Notes\\a.md', 'C:\\Notes\\a.md', undefined],
  ])('%s', (code, path, line) => expect(writtenFile(code)).toEqual({ path, line }))

  test.each([
    'bun test', 'cat src/app.ts', 'ls src/', '/bin/cat /tmp/a.txt', './build.sh a.md', 'git add a.md', '/api/users', '/clear', 'feature/files',
    'application/json', 'process.env', 'console.log', 'Math.log', 'response.json', 'https://example.com/a.md', 'a/*.ts', '{a,b}.ts', 'x = a.ts', '', '/', '~/', 'src/app.ts:0:0:0',
  ])('not %s', code => expect(writtenFile(code)).toBeNull())
})

test('links to files with a line, and to folders', () => {
  expect(resolveMarkdownLinkTarget('src/app.ts:12')).toEqual({ kind: 'file', path: 'src/app.ts', line: 12 })
  expect(resolveMarkdownLinkTarget('/Users/you/a.ts#L3-L9')).toEqual({ kind: 'file', path: '/Users/you/a.ts', line: 3 })
  expect(resolveMarkdownLinkTarget('/Users/you/My%20notes')).toEqual({ kind: 'file', path: '/Users/you/My notes' })
  expect(resolveMarkdownLinkTarget('../notes/')).toEqual({ kind: 'file', path: '../notes/' })
  for (const url of ['https://example.com/', 'example.com', 'localhost:3000', '#top', 'sonjjagents://files/a.md', 'mailto:a@b.md', '/docs']) {
    expect(resolveMarkdownLinkTarget(url).kind).toBe('url')
  }
  expect(linkedFile('javascript:alert(1)/a.md')).toBeNull()
})

test('paths in plain text', () => {
  expect(paths('see .agents/docs/files.md, then')).toEqual(['.agents/docs/files.md'])
  expect(paths('mở Ghi-chú/Dự-án.md nhé')).toEqual(['Ghi-chú/Dự-án.md'])
  expect(paths('it is in /Users/you/notes/work.')).toEqual(['/Users/you/notes/work'])
  expect(paths('/Users/you/notes/a.md')).toEqual(['/Users/you/notes/a.md'])
  expect(paths('GET /api/users and and/or')).toEqual([])
  expect(paths('https://example.com/Users/you/notes')).toHaveLength(1)
  expect(preprocessLinks('in ~/notes now')).toBe('in [~/notes](~/notes) now')
})

test('only code with a path is a link, and never inside another link', () => {
  const html = (code: string, isPlain = false) => {
    const element = React.createElement(FileCode, { onFileClick: () => {} }, code)
    return renderToStaticMarkup(isPlain ? React.createElement(NoFileCode, null, element) : element)
  }
  expect(html('src/app.ts')).toContain('role="link"')
  expect(html('bun test')).not.toContain('role="link"')
  expect(html('src/app.ts', true)).not.toContain('role="link"')
})

test('a line after a path in plain text goes with the link', () => {
  for (const path of ['src/app.ts:40', 'src/app.ts:40-52', 'src/app.ts:40:7', '/Users/you/a.ts#L7', 'main.rs:4']) {
    expect(preprocessLinks(`see ${path}, now`)).toBe(`see [${path}](${path}), now`)
    expect(resolveMarkdownLinkTarget(path)).toMatchObject({ kind: 'file', line: expect.any(Number) })
  }
  expect(preprocessLinks('see src/app.ts: it works')).toBe('see [src/app.ts](src/app.ts): it works')
})

test('names of files that look like web sites, and the other way round', () => {
  for (const name of ['README.md', 'README.md:12', 'setup.py']) expect(detectLinks(`see ${name} now`)).toMatchObject([{ type: 'file', url: name }])
  for (const site of ['bun.sh', 'docs.rs', 'https://example.md', 'example.com:8080', 'example.com/a.md']) expect(detectLinks(`see ${site} now`)).toMatchObject([{ type: 'url' }])
  expect(paths('call console.log here')).toEqual([])
})

test('a path with a space in it gives no link to somewhere else', () => {
  expect(paths('in /Users/you/My notes/a.md now')).toEqual([])
  expect(paths('in /Users/you/My very own/a.md now')).not.toContain('/Users/you/My')
  expect(paths('in /Users/you/notes and src/a.md')).toContain('src/a.md')
  expect(paths('in /Users/you/notes. See src/a.md')).toEqual(['/Users/you/notes', 'src/a.md'])
  expect(paths('/Users/you/a.md src/b.md')).toEqual(['/Users/you/a.md', 'src/b.md'])
})

test('words written up to a path without a space are not part of it', () => {
  for (const text of ['修改了src/app.ts 文件', 'これはsrc/app.ts です']) expect(paths(text)).toEqual([])
  expect(paths('修改了 src/app.ts')).toEqual(['src/app.ts'])
})

test.each([
  ['a block still being written', '```bash\ncd /Users/you/notes && cat src/a.ts'],
  ['a block of ~~~', '~~~\ncd /Users/you/notes\n~~~'],
  ['a longer fence around a shorter one', '````\n```\n/Users/you/a\n```\n/Users/you/b\n````'],
  ['a block in a list', '- ```\n  /Users/you/a\n  ```'],
  ['a block in a quote', '> ```\n> /Users/you/a\n> ```'],
  ['two backticks', 'run ``cat `x` /Users/you/notes`` now'],
  ['code over two lines', 'run `cat\n/Users/you/notes` now'],
])('no links in code: %s', (_, text) => expect(preprocessLinks(text)).toBe(text))

test('links around code', () => {
  expect(preprocessLinks('```\na.ts\n```\nsee src/a.ts')).toBe('```\na.ts\n```\nsee [src/a.ts](src/a.ts)')
  expect(preprocessLinks('a stray ` here\n\nsee src/a.ts and `b`')).toBe('a stray ` here\n\nsee [src/a.ts](src/a.ts) and `b`')
})

test('folders in a note stay text, files are links', () => {
  expect(preprocessLinks('in ~/notes and src/a.ts', false)).toBe('in ~/notes and [src/a.ts](src/a.ts)')
})

test('odd text does not take long', () => {
  const start = performance.now()
  for (const piece of ['`', '` ', '``a', '/Users/you/a ', '~/a b ', '> - ', 'a.ts:1-', 'é'.repeat(50)]) preprocessLinks(piece.repeat(20_000 / piece.length))
  expect(performance.now() - start).toBeLessThan(3000)
})

test('text picked to be copied does not open the file', () => {
  const picked = { isCollapsed: false } as Selection
  const none = { isCollapsed: true } as Selection
  expect(isPicking(1, none)).toBe(false)
  expect(isPicking(1, picked)).toBe(true)
  expect(isPicking(2, none)).toBe(true)
  expect(isPicking(0, picked)).toBe(false)
})
