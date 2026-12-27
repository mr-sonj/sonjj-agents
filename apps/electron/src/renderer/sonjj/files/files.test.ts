import { describe, expect, test } from 'bun:test'
import { history, undo } from '@codemirror/commands'
import { EditorState, Text } from '@codemirror/state'
import type { FilesApi } from './api'
import { isEditorKey } from './editor-keys'
import { lineEnd, pastedText, textFromDisk } from './editor-text'
import { splitNote } from './frontmatter'
import { OpenFile } from './open-file'
import { isIn, movedPath, nameOf } from './paths'
import { FilesStore, filesStore, saveAllFiles } from './store'
import { findWikiLinks, relativeLinkTarget, wikiLinksToMarkdown, wikiLinkTarget, wikiLinkUrl } from './wiki-links'

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))

/** A disk whose writes can be held back. */
function fakeDisk(start: Record<string, string>) {
  const files = new Map(Object.entries(start).map(([path, text]) => [path, { text, version: '1' }]))
  const writes: string[] = []
  let count = 1
  let gate: Promise<void> = Promise.resolve()
  let writing = 0
  let failing = false
  const disk = {
    files, writes, mostAtOnce: 0,
    fail: (on: boolean) => { failing = on },
    hold: () => { let open!: () => void; gate = new Promise(resolve => { open = resolve }); return open },
    change: (path: string, text: string) => files.set(path, { text, version: String(++count) }),
    api: (async (op: string, request: any) => {
      await gate
      if (failing) throw new Error('offline')
      if (op === 'read') return { ...files.get(request.path)! }
      if (op === 'stat') return request.paths.map((path: string) => files.get(path)?.version ?? null)
      if (op === 'trash') { files.delete(request.path); return null }
      if (op === 'rename') {
        const to = request.path.replace(/[^/]+$/, request.name)
        for (const [path, file] of [...files]) if (isIn(path, request.path)) { files.delete(path); files.set(movedPath(path, request.path, to), file) }
        return { name: request.name, path: to, kind: 'file' }
      }
      if (op === 'write') {
        disk.mostAtOnce = Math.max(disk.mostAtOnce, ++writing)
        await tick(5)
        writing--
        if (request.version !== null && files.get(request.path)?.version !== request.version) return { conflict: true }
        writes.push(request.text)
        return { version: disk.change(request.path, request.text).get(request.path)!.version }
      }
      throw new Error(op)
    }) as unknown as FilesApi,
  }
  return disk
}

describe('OpenFile', () => {
  const open = (disk: ReturnType<typeof fakeDisk>) => new OpenFile('/a.md', 'one', '1', disk.api, 5)

  test('saves once typing stops, and not when nothing changed', async () => {
    const disk = fakeDisk({ '/a.md': 'one' })
    const file = open(disk)
    for (const text of ['one ', 'one t', 'one two']) file.edit(text)
    await tick(40)
    expect(disk.writes).toEqual(['one two'])
    file.edit('x')
    file.edit('one two')
    await tick(40)
    expect(disk.writes).toHaveLength(1)
    expect(file.state).toMatchObject({ dirty: false, problem: null, loads: 0 })
  })

  test('never writes twice at once, and saves what was typed during a write', async () => {
    const disk = fakeDisk({ '/a.md': 'one' })
    const file = open(disk)
    file.edit('two')
    const first = file.save()
    file.edit('three')
    expect(await Promise.all([first, file.save(), file.save()])).toEqual([false, true, true])
    expect(disk.files.get('/a.md')!.text).toBe('three')
    expect(disk.mostAtOnce).toBe(1)
  })

  test('a change by someone else stops saving until the user chooses', async () => {
    const disk = fakeDisk({ '/a.md': 'one' })
    const file = open(disk)
    disk.change('/a.md', 'agent')
    file.edit('mine')
    await tick(40)
    file.edit('mine too')
    await tick(40)
    expect(file.state.problem).toEqual({ kind: 'conflict' })
    expect(disk.files.get('/a.md')!.text).toBe('agent')
    expect(await file.overwrite()).toBe(true)
    expect(disk.files.get('/a.md')!.text).toBe('mine too')

    disk.change('/a.md', 'agent again')
    file.edit('mine')
    await file.save()
    await file.reload()
    expect(file.state).toMatchObject({ text: 'agent again', dirty: false, problem: null })
    file.edit('after')
    expect(await file.save()).toBe(true)
  })

  test('the text on disk can be seen without taking it', async () => {
    const disk = fakeDisk({ '/a.md': 'one' })
    const file = open(disk)
    file.edit('mine')
    disk.change('/a.md', 'theirs')
    await file.save()
    expect(await file.onDisk()).toBe('theirs')
    expect(file.state).toMatchObject({ text: 'mine', dirty: true, problem: { kind: 'conflict' } })
    disk.files.delete('/a.md')
    expect(await file.onDisk()).toBe('')
  })

  test('a change on disk is taken in when nothing is typed here', async () => {
    const disk = fakeDisk({ '/a.md': 'one' })
    const file = open(disk)
    disk.change('/a.md', 'agent')
    await file.seenOnDisk('2')
    expect(file.state).toMatchObject({ text: 'agent', loads: 1, dirty: false })
    expect(await file.seenOnDisk(null)).toBe('gone')
  })

  test('typing while the disk is read loses nothing', async () => {
    const disk = fakeDisk({ '/a.md': 'one' })
    const file = open(disk)
    disk.change('/a.md', 'agent')
    const release = disk.hold()
    const seen = file.seenOnDisk('2')
    file.edit('one, typed')
    release()
    await seen
    expect(file.state).toMatchObject({ text: 'one, typed', problem: { kind: 'conflict' } })
    await tick(40)
    expect(disk.files.get('/a.md')!.text).toBe('agent')
  })

  test('keeps the text when saving fails, and saves it later', async () => {
    const disk = fakeDisk({ '/a.md': 'one' })
    const file = open(disk)
    disk.fail(true)
    file.edit('two')
    expect(await file.save()).toBe(false)
    expect(file.state).toMatchObject({ text: 'two', dirty: true, problem: { kind: 'error', message: 'offline' } })
    disk.fail(false)
    await file.seenOnDisk('1')
    expect(file.state).toMatchObject({ dirty: false, problem: null })
    expect(disk.writes).toEqual(['two'])
  })

  test('typing back to what is saved clears a failed save', async () => {
    const disk = fakeDisk({ '/a.md': 'one' })
    const file = open(disk)
    disk.fail(true)
    file.edit('two')
    await file.save()
    file.edit('one')
    expect(file.state).toMatchObject({ dirty: false, problem: null })
  })

  test('a failed reload can be tried again, and drops nothing typed since', async () => {
    const disk = fakeDisk({ '/a.md': 'one' })
    const file = open(disk)
    disk.change('/a.md', 'agent')
    disk.fail(true)
    await file.seenOnDisk('2')
    expect(file.state).toMatchObject({ text: 'one', problem: { kind: 'load', message: 'offline' } })
    disk.fail(false)
    await file.retry()
    expect(file.state).toMatchObject({ text: 'agent', problem: null })

    disk.change('/a.md', 'agent again')
    disk.fail(true)
    await file.seenOnDisk('3')
    disk.fail(false)
    file.edit('mine')
    await file.retry()
    expect(file.state).toMatchObject({ text: 'mine', problem: { kind: 'conflict' } })
    expect(disk.files.get('/a.md')!.text).toBe('agent again')
  })
})

describe('the text in the editor', () => {
  const editor = (text: string) => EditorState.create({
    doc: Text.of(text.split(lineEnd(text))),
    extensions: [history(), EditorState.lineSeparator.of(lineEnd(text))],
  })

  test('undo takes back what was typed, never what came from disk', () => {
    let state = editor('one\ntwo\n')
    state = state.update({ changes: { from: 0, insert: 'typed ' } }).state
    state = state.update(textFromDisk(state, 'typed one\nagent\n')).state
    undo({ state, dispatch: transaction => { state = transaction.state } })
    expect(state.sliceDoc()).toBe('one\nagent\n')
    expect(undo({ state, dispatch: () => {} })).toBe(false)
  })

  test('pasted lines get the line ends of the file', () => {
    for (const [file, expected] of [['a\r\nb', 'x\r\ny\r\nz'], ['a\nb', 'x\ny\nz']] as const) {
      const state = editor(file)
      const pasted = pastedText('x\ny\r\nz', state)
      expect(pasted).toBe(expected)
      expect(state.toText(pasted).lines).toBe(3)
    }
  })

  test('keeps the keys the app uses elsewhere', () => {
    const key = (code: string, more = {}, inEditor = true) => isEditorKey({
      code, shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, ...more,
      target: { closest: () => inEditor ? {} : null } as unknown as Element,
    })
    expect([key('Tab', { shiftKey: true }), key('BracketLeft', { metaKey: true })]).toEqual([true, true])
    expect([key('Tab', { shiftKey: true }, false), key('KeyN', { metaKey: true }), key('BracketLeft', { metaKey: true, shiftKey: true })]).toEqual([false, false, false])
  })
})

describe('FilesStore', () => {
  test('one tab per file, even when opened twice at once', async () => {
    const store = new FilesStore(fakeDisk({ '/a.md': '', '/b.md': '' }).api)
    await Promise.all([store.open('/a.md'), store.open('/a.md')])
    await store.open('/b.md')
    await store.open('/a.md')
    expect(store.state.tabs.map(tab => tab.state.path)).toEqual(['/a.md', '/b.md'])
    expect(store.state.active!.state.path).toBe('/a.md')
  })

  test('closing all saves what was typed, and keeps the files it cannot save', async () => {
    const disk = fakeDisk({ '/a.md': 'one', '/b.md': 'one', '/c.md': '' })
    const store = new FilesStore(disk.api)
    for (const path of ['/a.md', '/b.md', '/c.md']) await store.open(path)
    const [a, b] = store.state.tabs
    a!.edit('two')
    disk.change('/b.md', 'agent')
    b!.edit('mine')
    expect(await store.closeAll()).toEqual([b!])
    expect(store.state.tabs).toEqual([b!])
    expect(store.state.active).toBe(b!)
    expect(disk.files.get('/a.md')!.text).toBe('two')
    expect(disk.files.get('/b.md')!.text).toBe('agent')
  })

  test('renaming a folder takes its open files along, with what was typed', async () => {
    const disk = fakeDisk({ '/x/a.md': 'one', '/xy/a.md': '' })
    const store = new FilesStore(disk.api)
    await store.open('/x/a.md')
    await store.open('/xy/a.md')
    store.state.tabs[0]!.edit('two')
    await store.rename('/x', 'z')
    expect(store.state.tabs.map(tab => tab.state.path)).toEqual(['/z/a.md', '/xy/a.md'])
    store.state.tabs[0]!.edit('three')
    await store.saveAll()
    expect(disk.files.get('/z/a.md')!.text).toBe('three')
    expect(disk.files.has('/x/a.md')).toBe(false)
  })

  test('a file sent to the trash closes and is not written again', async () => {
    const disk = fakeDisk({ '/a.md': 'one', '/b.md': '' })
    const store = new FilesStore(disk.api)
    await store.open('/b.md')
    await store.open('/a.md')
    const tab = store.state.active!
    tab.edit('two')
    await store.trash('/a.md')
    tab.edit('three')
    await tab.save()
    expect(disk.files.has('/a.md')).toBe(false)
    expect(store.state.active!.state.path).toBe('/b.md')
  })

  test('a file with text that cannot be saved does not go to the trash', async () => {
    const disk = fakeDisk({ '/x/a.md': 'one', '/b.md': '' })
    const store = new FilesStore(disk.api)
    await store.open('/x/a.md')
    await store.open('/b.md')
    const tab = store.state.tabs[0]!
    disk.change('/x/a.md', 'agent')
    tab.edit('mine')
    expect(await store.trash('/x')).toBe(tab)
    expect(disk.files.has('/x/a.md')).toBe(true)
    expect(store.state).toMatchObject({ active: tab })
    expect(tab.state.text).toBe('mine')
  })

  test('only a file the user asks for gets the keyboard', async () => {
    const disk = fakeDisk({ '/a.md': '', '/b.md': '' })
    const store = new FilesStore(disk.api)
    await store.open('/a.md')
    await store.open('/b.md')
    expect([store.takeFocus(), store.takeFocus()]).toEqual([true, false])
    disk.files.delete('/b.md')
    await store.refresh()
    expect(store.state.active!.state.path).toBe('/a.md')
    expect(store.takeFocus()).toBe(false)
  })

  test('a file that cannot be looked at does not keep others from being', async () => {
    const disk = fakeDisk({ '/a.md': 'one', '/b.md': 'one' })
    const store = new FilesStore((async (op: string, request: any) => {
      const result = await (disk.api as any)(op, request)
      return op === 'stat' ? [{ unknown: true }, result[1]] : result
    }) as unknown as FilesApi)
    await store.open('/a.md')
    await store.open('/b.md')
    disk.change('/b.md', 'agent')
    await store.refresh()
    expect(store.state.tabs.map(tab => tab.state.text)).toEqual(['one', 'agent'])
  })

  test('leaving a workspace saves its files, and does not wait for ever', async () => {
    const disk = fakeDisk({ '/a.md': 'one' })
    const before = (globalThis as any).window
    ;(globalThis as any).window = { electronAPI: { sonjjFiles: (_: string, { op, ...request }: any) => (disk.api as any)(op, request) } }
    try {
      const store = filesStore('leaving')
      await store.open('/a.md')
      store.state.active!.edit('two')
      expect(await saveAllFiles()).toBe(true)
      expect(disk.files.get('/a.md')!.text).toBe('two')
      store.state.active!.edit('three')
      const release = disk.hold()
      expect(await saveAllFiles(20)).toBe(false)
      release()
    } finally {
      (globalThis as any).window = before
    }
  })

  test('a tab that cannot be saved stays open', async () => {
    const disk = fakeDisk({ '/a.md': 'one' })
    const store = new FilesStore(disk.api)
    await store.open('/a.md')
    store.state.active!.edit('two')
    disk.fail(true)
    expect(await store.close(store.state.active!)).toBe(false)
    expect(store.state.tabs).toHaveLength(1)
  })

  test('refresh closes files that are gone, except with unsaved text', async () => {
    const disk = fakeDisk({ '/a.md': '', '/b.md': '' })
    const store = new FilesStore(disk.api)
    await store.open('/a.md')
    await store.open('/b.md')
    store.state.tabs[1]!.edit('typed')
    disk.files.clear()
    await store.refresh()
    expect(store.state.tabs.map(tab => tab.state)).toMatchObject([{ path: '/b.md', text: 'typed', problem: { kind: 'conflict' } }])
  })
})

describe('wiki links', () => {
  const back = (markdown: string) => [...wikiLinksToMarkdown(markdown).matchAll(/\]\((wikilink:[^)]*)\)/g)].map(match => wikiLinkTarget(match[1]!)!.target)

  test('become links that name the same file', () => {
    expect(wikiLinksToMarkdown('[[a]] [[b/c|shown]]')).toBe('[a](wikilink:a) [shown](wikilink:b%2Fc)')
    expect(back('[[Ghi chú (1)]] and [[x#Part]] and ![[pic.png]]')).toEqual(['Ghi chú (1)', 'x', 'pic.png'])
    expect(back('| [[a\\|b]] |')).toEqual(['a'])
    expect(wikiLinksToMarkdown('[[#Part]]')).toBe('[Part](wikilink:#Part)')
    expect(wikiLinkTarget(wikiLinkUrl({ target: 'a (b)', heading: 'Phần 1' }))).toEqual({ target: 'a (b)', heading: 'Phần 1' })
  })

  test('are left alone in code', () => {
    for (const code of ['`[[a]]`', '``x ` [[a]]``', '```\n[[a]]\n```', '~~~md\n[[a]]\n~~~', '```\n[[a]]']) expect(wikiLinksToMarkdown(code)).toBe(code)
    expect(back('```\nx\n```\n[[a]]\n`y` [[b]]')).toEqual(['a', 'b'])
  })

  test('are found where they are', () => {
    expect(findWikiLinks('x [[a|b]]')).toEqual([{ from: 2, to: 9, target: 'a', heading: '', label: 'b' }])
  })

  test('ordinary links to files are told from web links', () => {
    expect(relativeLinkTarget('./b%20c.md#x')).toBe('b c.md')
    expect(relativeLinkTarget('../a.md')).toBe('../a.md')
    expect(['/a/b.md', 'file:///a/b%20c.md', 'C:\\x\\a.md'].map(relativeLinkTarget)).toEqual(['/a/b.md', '/a/b c.md', 'C:\\x\\a.md'])
    for (const url of ['https://a.b', 'mailto:a@b.c', '#part', '//a.b/c']) expect(relativeLinkTarget(url)).toBe(null)
  })
})

test('splitNote', () => {
  expect(splitNote('---\ntags: [a, b]\ndate: 2026-01-02\n---\n# Hi')).toMatchObject({ properties: [['tags', ['a', 'b']], ['date', '2026-01-02']], body: '# Hi' })
  expect(splitNote('---\r\na: 1\r\n---\r\nx')).toMatchObject({ properties: [['a', 1]], body: 'x' })
  expect(splitNote('---\n---\nx')).toEqual({ properties: null, raw: '', body: 'x' })
  expect(splitNote('---\na: [\n---\nx')).toEqual({ properties: null, raw: 'a: [', body: 'x' })
  expect(splitNote('text\n---\na: 1\n---\n').body).toBe('text\n---\na: 1\n---\n')
})

test('paths of either system', () => {
  expect(nameOf('C:\\x\\a.md')).toBe('a.md')
  expect([isIn('/a/b', '/a'), isIn('/ab', '/a'), isIn('/a', '/a')]).toEqual([true, false, true])
  expect(movedPath('/a/b.md', '/a', '/c')).toBe('/c/b.md')
})
