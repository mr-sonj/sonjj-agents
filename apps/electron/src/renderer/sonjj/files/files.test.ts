import { describe, expect, test } from 'bun:test'
import { history, undo } from '@codemirror/commands'
import { ChangeSet, EditorState, Text } from '@codemirror/state'
import type { FilesApi } from './api'
import { canGoInto } from './dragging'
import { isEditorKey, NOTE_CLASS } from './editor-keys'
import { lineEnd, pastedText, textFromDisk } from './editor-text'
import { splitNote } from './frontmatter'
import { OpenFile } from './open-file'
import { folderOf, isIn, movedPath, nameOf } from './paths'
import { movedRange, pastedPictures, pictureName } from './put-pictures'
import { FilesStore, filesStore, saveAllFiles } from './store'
import { findTags, tagOf, tagsToMarkdown, tagUrl } from './tags'
import { findWikiLinks, linkAt, relativeLinkTarget, wikiLinksToMarkdown, wikiLinkTarget, wikiLinkUrl } from './wiki-links'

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
      throw new Error(`Unknown file operation: ${op}`)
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

  test('changes to different lines go together', async () => {
    const start = 'one\ntwo\nthree\n'
    const disk = fakeDisk({ '/a.md': start })
    const file = new OpenFile('/a.md', start, '1', disk.api, 5)
    disk.change('/a.md', 'ONE\ntwo\nthree\n')
    file.edit('one\ntwo\nTHREE\n')
    await tick(80)
    expect(file.state).toMatchObject({ text: 'ONE\ntwo\nTHREE\n', dirty: false, problem: null })
    expect(disk.files.get('/a.md')!.text).toBe('ONE\ntwo\nTHREE\n')

    file.edit('ONE\ntwo\nTHREE\nfour\n')
    disk.change('/a.md', '1\ntwo\nTHREE\n')
    await file.seenOnDisk(disk.files.get('/a.md')!.version)
    expect(await file.save()).toBe(true)
    expect(disk.files.get('/a.md')!.text).toBe('1\ntwo\nTHREE\nfour\n')
  })

  test('in a shared folder, what was just saved stays when the text of somebody else comes without it', async () => {
    const start = 'one\ntwo\nthree\n'
    const theirs = 'ONE\ntwo\nthree\n'
    for (const isShared of [true, false]) {
      const disk = fakeDisk({ '/a.md': start })
      const file = new OpenFile('/a.md', start, '1', disk.api, 5, () => isShared)
      file.edit('one\ntwo\nTHREE\n')
      expect(await file.save()).toBe(true)
      disk.change('/a.md', theirs)
      await file.seenOnDisk(disk.files.get('/a.md')!.version)
      expect(file.state).toMatchObject({ text: isShared ? 'ONE\ntwo\nTHREE\n' : theirs, dirty: isShared, problem: null })
      // Merged by the other computer meanwhile: nothing is left to write
      const writes = disk.writes.length
      disk.change('/a.md', 'ONE\ntwo\nTHREE\n')
      await file.seenOnDisk(disk.files.get('/a.md')!.version)
      expect(file.state).toMatchObject({ text: 'ONE\ntwo\nTHREE\n', dirty: false })
      await tick(20)
      expect(disk.writes.length).toBe(writes)
      // Asked for: exactly what the disk has
      disk.change('/a.md', theirs)
      await file.reload()
      expect(file.state).toMatchObject({ text: theirs, dirty: false })
    }
  })

  test('in a shared folder, typing goes on while both texts are being merged', async () => {
    const text = (first: string, last: string) => `one${first}\ntwo\nthree${last}\n`
    const disk = fakeDisk({ '/a.md': text('', '') })
    const file = new OpenFile('/a.md', text('', ''), '1', disk.api, 1000, () => true)
    const arrives = async (content: string) => {
      disk.change('/a.md', content)
      await file.seenOnDisk(disk.files.get('/a.md')!.version)
    }
    file.edit(text(' o1', ''))
    await file.save()
    file.edit(text(' o1 o2', ''))
    // Theirs, theirs again, and then both
    await arrives(text('', ' g1'))
    expect(file.state).toMatchObject({ text: text(' o1 o2', ' g1'), problem: null })
    await arrives(text('', ' g1 g2'))
    expect(file.state).toMatchObject({ text: text(' o1 o2', ' g1 g2'), problem: null })
    await arrives(text(' o1', ' g1 g2'))
    expect(file.state).toMatchObject({ text: text(' o1 o2', ' g1 g2'), problem: null })
    await file.save()
    expect(disk.files.get('/a.md')!.text).toBe(text(' o1 o2', ' g1 g2'))
    file.close()
  })

  test('in a shared folder, what is taken back on disk stays taken back', async () => {
    const disk = fakeDisk({ '/a.md': 'one\ntwo\nthree\n' })
    const file = new OpenFile('/a.md', 'one\ntwo\nthree\n', '1', disk.api, 5, () => true)
    const save = async (text: string) => { file.edit(text); expect(await file.save()).toBe(true) }
    const arrives = async (text: string) => { disk.change('/a.md', text); await file.seenOnDisk(disk.files.get('/a.md')!.version) }
    await save('one\ntyped\nthree\n')
    await arrives('one\ntwo\nthree\n')
    expect(file.state).toMatchObject({ text: 'one\ntwo\nthree\n', dirty: false })
    // Git goes back further than what this tab started from
    await save('one\ntyped\nthree\n')
    file.forgetRecent()
    await arrives('zero\ntwo\nthree\n')
    expect(file.state).toMatchObject({ text: 'zero\ntwo\nthree\n', dirty: false })
  })

  test('saving while somebody else wrote other lines puts both on disk before it answers', async () => {
    const disk = fakeDisk({ '/a.md': 'one\ntwo\nthree\n' })
    const file = new OpenFile('/a.md', 'one\ntwo\nthree\n', '1', disk.api, 1000)
    disk.change('/a.md', 'ONE\ntwo\nthree\n')
    file.edit('one\ntwo\nTHREE\n')
    expect(await file.save()).toBe(true)
    expect(disk.files.get('/a.md')!.text).toBe('ONE\ntwo\nTHREE\n')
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
    const key = (code: string, more = {}, editor: string | null = 'code') => isEditorKey({
      code, key: code.replace(/^Key/, '').toLowerCase(), shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, ...more,
      target: { closest: () => editor && { classList: { contains: (name: string) => name === editor } } } as unknown as Element,
    })
    const meta = { metaKey: true }
    expect([key('Tab', { shiftKey: true }), key('BracketLeft', meta), key('KeyF', meta), key('KeyG', { ...meta, shiftKey: true })]).toEqual([true, true, true, true])
    expect([key('Tab', { shiftKey: true }, null), key('KeyN', meta), key('BracketLeft', { ...meta, shiftKey: true }), key('KeyF', meta, null)]).toEqual([false, false, false, false])
    // Bold in a note, the sidebar everywhere else
    expect([key('KeyB', meta, NOTE_CLASS), key('KeyB', meta), key('KeyB', meta, null), key('KeyB', { ...meta, shiftKey: true }, NOTE_CLASS)]).toEqual([true, false, false, false])
  })
})

test('pictures are taken from the clipboard, but not in place of text', () => {
  const picture = { name: 'image.png' }
  expect(pastedPictures('', [picture, { name: 'a.pdf' }])).toEqual([picture])
  expect(pastedPictures('a\tb', [picture])).toEqual([])
  expect(pastedPictures('cat.jpg', [{ name: 'cat.jpg' }])).toHaveLength(1)
  expect(pictureName('image.png', new Date(2026, 0, 2, 3, 4, 5))).toBe('Pasted image 20260102030405.png')
  expect(pictureName('cat.jpg')).toBe('cat.jpg')
})

describe('tabs of last time', () => {
  const memory = (paths: string[], active: string | null = null) => {
    const kept = { paths, active }
    return { kept: () => kept, read: () => ({ ...kept }), write: (tabs: { paths: string[]; active: string | null }) => { Object.assign(kept, tabs) } }
  }
  const open = (store: FilesStore) => store.state.tabs.map(tab => tab.state.path)

  test('come back in their order, without the keyboard, and without files that are gone', async () => {
    const tabs = memory(['/a.md', '/gone.md', '/b.md'], '/b.md')
    const store = new FilesStore(fakeDisk({ '/a.md': '', '/b.md': '' }).api, tabs)
    await Promise.all([store.refresh(), store.refresh()])
    expect(open(store)).toEqual(['/a.md', '/b.md'])
    expect(store.state).toMatchObject({ covering: false, focuses: 0 })
    expect(store.state.active!.state.path).toBe('/b.md')
    expect(store.takeFocus()).toBe(false)
    expect(tabs.kept()).toEqual({ paths: ['/a.md', '/b.md'], active: '/b.md' })
    await store.close(store.state.active!)
    expect(tabs.kept()).toEqual({ paths: ['/a.md'], active: '/a.md' })
    await store.rename('/a.md', { name: 'c.md' })
    expect(tabs.kept().paths).toEqual(['/c.md'])
  })

  test('are not forgotten while the server is away', async () => {
    const disk = fakeDisk({ '/a.md': '' })
    const tabs = memory(['/a.md'])
    const store = new FilesStore(disk.api, tabs)
    disk.fail(true)
    await store.refresh()
    store.toggleFolder('/x')
    expect(tabs.kept().paths).toEqual(['/a.md'])
    disk.fail(false)
    await store.refresh()
    expect(open(store)).toEqual(['/a.md'])
  })

  test('a file opened meanwhile stays the one shown, in one tab', async () => {
    const disk = fakeDisk({ '/a.md': '', '/b.md': '' })
    const store = new FilesStore(disk.api, memory(['/a.md', '/b.md'], '/a.md'))
    await Promise.all([store.refresh(), store.open('/b.md')])
    expect(open(store).sort()).toEqual(['/a.md', '/b.md'])
    expect(store.state.active!.state.path).toBe('/b.md')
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
    await store.rename('/x', { name: 'z' })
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
  // A whole Windows drive
  expect([isIn('D:\\a.md', 'D:\\'), isIn('E:\\a.md', 'D:\\')]).toEqual([true, false])
  expect(['D:\\x\\a.md', 'D:\\a.md', 'D:\\', '/a'].map(folderOf)).toEqual(['D:\\x', 'D:\\', '', ''])
})

test('renaming with links saves first, leaves alone what could not be saved, and shows the new links', async () => {
  const disk = fakeDisk({ '/old.md': '', '/n.md': '[[old]]', '/stuck.md': '[[old]]' })
  const asked: any[] = []
  const api = (async (op: string, request: any) => {
    if (op !== 'renameAndUpdate') return disk.api(op as 'read', request)
    asked.push(request, disk.files.get('/n.md')!.text)
    disk.change('/n.md', '[[new]] typed')
    return { entry: await disk.api('rename', request), failed: ['/stuck.md'] }
  }) as unknown as FilesApi
  const store = new FilesStore(api)
  for (const path of ['/old.md', '/n.md', '/stuck.md']) await store.open(path)
  const [, note, stuck] = store.state.tabs
  disk.change('/stuck.md', 'theirs')
  stuck!.edit('mine')
  note!.edit('[[old]] typed')
  expect(await store.rename('/old.md', { name: 'new.md' }, true)).toEqual(['/stuck.md'])
  expect(asked).toEqual([{ path: '/old.md', name: 'new.md', skip: ['/stuck.md'] }, '[[old]] typed'])
  expect(store.state.tabs.map(tab => tab.state.path)).toEqual(['/new.md', '/n.md', '/stuck.md'])
  expect(note!.state).toMatchObject({ text: '[[new]] typed', dirty: false, problem: null })
  expect(stuck!.state).toMatchObject({ text: 'mine', problem: { kind: 'conflict' } })
  // A server from before this
  expect(await store.linksTo('/new.md', { name: 'x.md' })).toEqual({ links: 0, notes: 0 })
  // Not knowing is not the same as none
  const slow = new FilesStore((async () => { throw new Error('Request timeout') }) as unknown as FilesApi)
  await expect(slow.linksTo('/a.md', { name: 'x.md' })).rejects.toThrow('timeout')
})

test('a tab is drawn from the first time it is shown', async () => {
  const disk = fakeDisk({ '/a.md': 'a', '/b.md': 'b' })
  const store = new FilesStore(disk.api, { read: () => ({ paths: ['/a.md', '/b.md'], active: '/b.md' }), write: () => {} })
  await store.refresh()
  const [a, b] = store.state.tabs
  expect([store.wasShown(a!), store.wasShown(b!)]).toEqual([false, true])
  store.show(a!)
  expect([store.wasShown(a!), store.wasShown(b!)]).toEqual([true, true])
})

test('whoever listens to the store learns the new name of a file', async () => {
  const store = new FilesStore(fakeDisk({ '/old.md': '![[#Part]]' }).api)
  await store.open('/old.md')
  const [tab] = store.state.tabs
  let seen = ''
  store.subscribe(() => { seen = tab!.state.path })
  await store.rename('/old.md', { name: 'new.md' })
  expect(seen).toBe('/new.md')
})

test('a file goes into any folder but its own, and a folder not into itself', () => {
  const entry = (path: string, kind: 'file' | 'folder' = 'file') => ({ name: '', path, kind })
  expect(canGoInto(entry('/r/a/n.md'), '/r')).toBe(true)
  expect(canGoInto(entry('/r/a/n.md'), '/r/a')).toBe(false)
  expect(['/r/a', '/r/a/b', '/r', '/r/ab'].map(folder => canGoInto(entry('/r/a', 'folder'), folder))).toEqual([false, false, false, true])
})

test('tags become links, but not in code, links or numbers', () => {
  expect(tagsToMarkdown('#a and #ý_tưởng/2 (#no) x#no #12\n# Title\n[#x y #z](u) `#c`\n```\n#d\n```\n#e'))
    .toBe('[#a](tag:a) and [#ý\\_tưởng/2](tag:%C3%BD_t%C6%B0%E1%BB%9Fng%2F2) (#no) x#no #12\n# Title\n[#x y #z](u) `#c`\n```\n#d\n```\n[#e](tag:e)')
  expect(tagsToMarkdown('[[Note #Part]] ![[Note #Part|x]] #a')).toBe('[[Note #Part]] ![[Note #Part|x]] [#a](tag:a)')
  expect(findTags('[[Note #Part|x]] #a')).toEqual([{ tag: 'a', from: 17, to: 19 }])
  expect(tagOf(tagUrl('#ý/b'))).toBe('ý/b')
  expect(tagOf('https://a.b')).toBeNull()
})

test('code in a line starts no block, and HTML has colors, not tags', () => {
  expect(tagsToMarkdown('```npm i``` x\n#a')).toBe('```npm i``` x\n[#a](tag:a)')
  expect(wikiLinksToMarkdown('```npm i``` x\n[[a]]')).toBe('```npm i``` x\n[a](wikilink:a)')
  const html = '<span style="color: #ff0000">x</span>'
  expect(tagsToMarkdown(`${html} #a`)).toBe(`${html} [#a](tag:a)`)
  expect(tagsToMarkdown('1 < 2 #a > 1')).toBe('1 < 2 [#a](tag:a) > 1')
})

test('an address may have parentheses in it', () => {
  const line = '[x](a/pic%20(1).png) [y](<b c.md>) https://a.b/c'
  expect([2, line.indexOf('[y]'), line.length].map(at => linkAt(line, at))).toEqual(['a/pic%20(1).png', 'b c.md', 'https://a.b/c'])
})

test('a picture takes the place of what is selected, not of what is typed while it is saved', () => {
  const selected = { from: 2, to: 6 }
  const after = (from: number, to: number, insert = '') => movedRange(selected, ChangeSet.of({ from, to, insert }, 10))
  expect(after(0, 0, 'abc')).toEqual({ from: 5, to: 9 })
  expect(after(6, 6, 'abc')).toEqual({ from: 2, to: 6 })
  expect(after(2, 6, 'abc')).toEqual({ from: 5, to: 5 })
  expect(movedRange({ from: 2, to: 2 }, ChangeSet.of({ from: 2, insert: 'abc' }, 10))).toEqual({ from: 5, to: 5 })
})
