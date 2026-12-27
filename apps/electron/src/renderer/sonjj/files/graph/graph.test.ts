import { describe, expect, test } from 'bun:test'
import type { FilesApi } from '../api'
import { FilesStore } from '../store'
import { Layout } from './layout'
import { layoutHost } from './layout-host'
import { MovingLayout, type LayoutPort } from './moving-layout'
import { around, byAge, colorsOf, foldersOf, found, ofKinds, isSameGraph, tagsOf, titleOf, unfolded, withoutOrphans, type Part } from './parts'
import { nameFade, NameRoom } from './names'
import { matcherOf } from './query'
import { DEFAULTS, fromObsidian, readSettings } from './settings'
import { MAX_ZOOM, newStand, pinch, zoomAt, type Stand } from './stand'

const note = (path: string, created = 1) => ({ kind: 'note' as const, path, created })
// a > b > c < d, e alone; b has a tag, c a picture and a missing note
const graph: Part & { root: string } = {
  root: '/r',
  nodes: [note('/r/a.md', 4), note('/r/x/b.md', 3), note('/r/x/y/c.md', 2), note('/r/xy/d.md', 1), note('/r/x/e.md', 5),
    { kind: 'tag', path: 'work/now' }, { kind: 'file', path: '/r/pic.png' }, { kind: 'missing', path: 'gone' }],
  links: [[0, 1], [1, 2], [3, 2], [1, 5], [2, 6], [2, 7]],
}
const tags = tagsOf(graph)
const names = ({ nodes }: Part) => nodes.map(({ path }) => path.replace('/r/', ''))
const local = (change: object) => around(graph, '/r/a.md', { ...DEFAULTS, ...change })

describe('what is shown', () => {
  test('tags and attachments only when asked for, missing notes unless not', () => {
    expect(names(ofKinds(graph, DEFAULTS))).toEqual(['a.md', 'x/b.md', 'x/y/c.md', 'xy/d.md', 'x/e.md', 'gone'])
    expect(names(ofKinds(graph, { tags: true, attachments: true, existingOnly: true }))).not.toContain('gone')
    expect(ofKinds(graph, { tags: true, attachments: true, existingOnly: false })).toEqual({ nodes: graph.nodes, links: graph.links })
  })

  test('a folder: what is in it and below it, not in a folder with a name that starts the same', () => {
    const inside = found(graph, '/r', tags, '/r/x', '')
    expect(names(inside)).toEqual(['x/b.md', 'x/y/c.md', 'x/e.md', 'work/now', 'gone'])
    expect(inside.links).toEqual([[0, 1], [0, 3], [1, 4]])
    expect(names(found(graph, '/r', tags, '/r/x', '-file:b'))).toEqual(['x/y/c.md', 'x/e.md', 'gone'])
    expect(names(withoutOrphans(inside))).not.toContain('x/e.md')
  })

  test('around a note: as deep as asked, along links to it, from it or both', () => {
    expect(names(local({}))).toEqual(['a.md', 'x/b.md'])
    expect(names(local({ depth: 2 }))).toEqual(['a.md', 'x/b.md', 'x/y/c.md', 'work/now'])
    expect(names(local({ depth: 3 }))).toContain('xy/d.md')
    expect(names(local({ depth: 3, incoming: false }))).not.toContain('xy/d.md')
    expect(names(local({ outgoing: false }))).toEqual(['a.md'])
    expect(names(around(graph, '/r/none.md', DEFAULTS))).toEqual([])
  })

  test('links between neighbors only when asked for', () => {
    const triangle: Part = { nodes: [note('/r/a.md'), note('/r/b.md'), note('/r/c.md')], links: [[0, 1], [0, 2], [1, 2]] }
    expect(around(triangle, '/r/a.md', DEFAULTS).links).toEqual([[0, 1], [0, 2]])
    expect(around(triangle, '/r/a.md', { ...DEFAULTS, neighborLinks: true }).links).toEqual(triangle.links)
  })

  test('a tag is shown around a note, but does not lead on to all others that have it', () => {
    const shared: Part = { nodes: [note('/r/a.md'), note('/r/b.md'), { kind: 'tag', path: 'x' }], links: [[0, 2], [1, 2]] }
    expect(names(around(shared, '/r/a.md', { ...DEFAULTS, depth: 5 }))).toEqual(['a.md', 'x'])
  })

  test('a missing note has only its name for a title', () => {
    expect(titleOf({ kind: 'missing', path: 'skills/one/SKILL' })).toBe('SKILL')
  })

  test('names come up when zooming in, later with a higher threshold', () => {
    expect(nameFade(1, 1)).toBeLessThan(nameFade(1, 0))
    expect(nameFade(0.8, -1)).toBeGreaterThan(nameFade(0.8, 0))
    expect(nameFade(1, 0)).toBeGreaterThan(nameFade(0.9, 0))
    expect([nameFade(0.05, 0), nameFade(8, 0)]).toEqual([0, 1])
    expect(nameFade(0.7, 0, 100)).toBeGreaterThan(nameFade(0.7, 0, 1))
  })

  test('a name is not put over another', () => {
    const room = new NameRoom()
    expect(room.take(0, 0, 100, 12)).toBe(true)
    expect(room.take(60, 5, 100, 12)).toBe(false)
    // What did not fit took nothing
    expect(room.take(130, 0, 30, 12)).toBe(true)
    expect(room.take(0, 40, 100, 12)).toBe(true)
  })

  test('the first group a node is in gives its color', () => {
    const groups = [{ query: '', color: '#000000' }, { query: 'tag:#work', color: '#111111' }, { query: 'path:x/', color: '#222222' }]
    expect(colorsOf(graph.nodes, groups, '/r', tags)).toEqual([null, '#111111', '#222222', null, '#222222', '#111111', null, null])
  })

  test('the oldest first, what is no note with the first that leads to it', () => {
    expect(byAge(graph).map(i => names(graph)[i])).toEqual(['xy/d.md', 'x/y/c.md', 'pic.png', 'gone', 'x/b.md', 'work/now', 'a.md', 'x/e.md'])
  })

  test('folders in the order of the tree, with all notes below them', () => {
    expect(foldersOf(graph)).toEqual([{ path: '/r/x', depth: 0, notes: 3 }, { path: '/r/x/y', depth: 1, notes: 1 }, { path: '/r/xy', depth: 0, notes: 1 }])
    expect(foldersOf({ root: 'C:\\r', nodes: [note('C:\\r\\x\\a.md')] })).toEqual([{ path: 'C:\\r\\x', depth: 0, notes: 1 }])
  })
})

test('a folded tree shows what is right in the open folders', () => {
  const folders = foldersOf({ root: '/r', nodes: [note('/r/a/b/c/1.md'), note('/r/a/d/1.md'), note('/r/e/f/1.md')] })
  const seen = (...open: string[]) => unfolded(folders, new Set(open)).map(({ path, hasFolders }) => `${path}${hasFolders ? '+' : ''}`)
  expect(seen()).toEqual(['/r/a+', '/r/e+'])
  expect(seen('/r/a')).toEqual(['/r/a+', '/r/a/b+', '/r/a/d', '/r/e+'])
  // Open, but in one that is not
  expect(seen('/r/a/b')).toEqual(['/r/a+', '/r/e+'])
})

test('searches: fields, quotes, not, OR, without accents', () => {
  const has = (query: string, path = 'Dự án/Kế hoạch 1.md', tags = ['việc/gấp']) => matcherOf(query)!({ path, tags })
  for (const query of ['ke hoach', 'path:"dự án"', 'path:"/Dự án"', 'file:hoạch', 'tag:#viec', 'tag:việc/gấp', '-file:x', 'zzz OR hoạch', '"kế hoạch 1"']) expect([query, has(query)]).toEqual([query, true])
  for (const query of ['án', 'path:"dự án" -hoạch', 'tag:vi', 'zzz hoạch', 'zzz OR yyy']) expect([query, has(query)]).toEqual([query, false])
  for (const query of ['', '  ', 'path:""', 'OR']) expect(matcherOf(query)).toBe(null)
})

test('settings of Obsidian, and what is broken in them left as by default', () => {
  const text = JSON.stringify({ showTags: true, hideUnresolved: true, linkDistance: 80, search: 'path:a', colorGroups: [{ query: 'tag:#a', color: { a: 1, rgb: 255 } }, { query: 1 }] })
  expect(fromObsidian(text)).toEqual({ ...DEFAULTS, tags: true, existingOnly: true, distance: 80, search: 'path:a', groups: [{ query: 'tag:#a', color: '#0000ff' }] })
  expect(readSettings({ repel: 'x', groups: {}, other: 1 })).toEqual(DEFAULTS)
  expect(readSettings(null)).toEqual(DEFAULTS)
})

describe('layout', () => {
  const settled = (count: number, links: Array<[number, number]>, known?: (i: number) => { x: number; y: number }, change: object = {}) => {
    const layout = new Layout(count, links, { ...DEFAULTS, ...change }, known)
    while (layout.isMoving) layout.tick()
    return layout
  }
  const distance = ({ x, y }: Layout, a: number, b: number) => Math.hypot(x[a]! - x[b]!, y[a]! - y[b]!)

  // At the default distance a link is longer than what so few notes keep between them
  test('linked notes end up closer than others', () => {
    const layout = settled(4, [[0, 1], [2, 3]], undefined, { distance: 30 })
    expect(distance(layout, 0, 1)).toBeLessThan(distance(layout, 0, 2))
    expect(distance(layout, 0, 1)).toBeLessThan(distance(layout, 1, 3))
  })

  test('notes all in one place come apart', () => {
    const layout = settled(6, [], () => ({ x: 5, y: 5 }))
    expect([...layout.x, ...layout.y].every(Number.isFinite)).toBe(true)
    expect(new Set([...layout.x].map((x, i) => `${x.toFixed(1)} ${layout.y[i]!.toFixed(1)}`)).size).toBeGreaterThan(1)
  })

  test('each slider does what it says', () => {
    const apart = (change: object, links: Array<[number, number]> = []) => distance(settled(2, links, undefined, change), 0, 1)
    expect(apart({ repel: 20 })).toBeGreaterThan(1.5 * apart({}))
    expect(apart({ center: 1 })).toBeLessThan(apart({}))
    expect(apart({ distance: 500 }, [[0, 1]])).toBeGreaterThan(apart({ distance: 100 }, [[0, 1]]))
    expect(apart({ distance: 30, link: 0.1 }, [[0, 1]])).toBeGreaterThan(apart({ distance: 30 }, [[0, 1]]))
  })

  test('a few notes stand on all sides of the one they link to', () => {
    const { x, y } = settled(8, Array.from({ length: 7 }, (_, i): [number, number] => [i + 1, 0]))
    const angles = [...x].slice(1).map((at, i) => Math.atan2(y[i + 1]! - y[0]!, at - x[0]!)).sort((a, b) => a - b)
    const gaps = angles.map((angle, i) => (angles[i + 1] ?? angles[0]! + 2 * Math.PI) - angle)
    expect(Math.max(...gaps)).toBeLessThan(Math.PI / 2)
  })

  test('dots do not cover each other, however weak the repel force', () => {
    const layout = settled(30, [], undefined, { repel: 0 })
    let least = Infinity
    for (let a = 0; a < 30; a++) for (let b = 0; b < a; b++) least = Math.min(least, distance(layout, a, b))
    expect(least).toBeGreaterThan(9)
  })

  test('a held note stays where it is put', () => {
    const layout = new Layout(2, [[0, 1]], DEFAULTS)
    layout.held = 0
    layout.x[0] = 300
    layout.tick()
    expect(layout.x[0]).toBe(300)
  })

  test('a note that is not there yet moves nothing', () => {
    const layout = new Layout(3, [[0, 1]], DEFAULTS)
    layout.present[0] = 0
    const { x: [x], y: [y] } = layout
    layout.tick()
    expect([layout.x[0], layout.y[0]]).toEqual([x, y])
  })

  test('nothing, one note', () => {
    expect(settled(0, []).count).toBe(0)
    expect(Number.isFinite(settled(1, []).x[0]!)).toBe(true)
  })
})

describe('the layout in a worker', () => {
  /** Answers when told to, as a worker does later */
  const moving = (count: number, known: (i: number) => { x: number; y: number } | undefined = () => undefined) => {
    const answers: Array<() => void> = []
    const sent: unknown[] = []
    const host = layoutHost(data => answers.push(() => port.onmessage?.({ data } as MessageEvent)))
    const port: LayoutPort & { isEnded: boolean } = {
      onmessage: null, onerror: null, isEnded: false,
      postMessage: message => { sent.push(message); host(structuredClone(message)) },
      terminate: () => { port.isEnded = true },
    }
    let seen = 0
    let failed = 0
    const layout = new MovingLayout(port, count, count > 1 ? [[0, 1]] : [], DEFAULTS, known, { known: 0, fresh: 0 }, () => { seen++ }, () => { failed++ })
    return { failed: () => failed, layout, port, sent, answer: () => answers.shift()?.(), seen: () => seen }
  }

  test('is shown with the first answer, or at once where notes are known', () => {
    const fresh = moving(3)
    expect(fresh.layout.isPlaced).toBe(false)
    fresh.answer()
    expect([fresh.layout.isPlaced, fresh.seen()]).toEqual([true, 1])
    expect(moving(3, i => i === 0 ? { x: 1, y: 2 } : undefined).layout.isPlaced).toBe(true)
  })

  test('says when the worker fails, once, and ends it', () => {
    const { port, failed } = moving(3)
    const fail = port.onerror!
    fail({} as ErrorEvent)
    expect([failed(), port.isEnded, port.onerror, port.onmessage]).toEqual([1, true, null, null])
  })

  test('asks for one step at a time, until all rests', () => {
    const { layout, sent, answer } = moving(3)
    layout.step()
    expect(sent).toHaveLength(1)
    answer()
    layout.step()
    layout.step()
    expect(sent).toHaveLength(2)
    for (let i = 0; i < 1000 && layout.isMoving; i++) { answer(); layout.step() }
    expect(layout.isMoving).toBe(false)
    const { length } = sent
    layout.step()
    expect(sent).toHaveLength(length)
  })

  test('an older answer does not take a held note away from the mouse', () => {
    const { layout, answer } = moving(3)
    answer()
    layout.step()
    layout.hold(0, { x: 500, y: 400 })
    answer()
    expect([layout.x[0], layout.y[0]]).toEqual([500, 400])
    layout.step()
    answer()
    expect([layout.x[0], layout.y[0]]).toEqual([500, 400])
    layout.release()
    layout.step()
    answer()
    expect(layout.x[0]).not.toBe(500)
  })

  test('new forces wake it up again', () => {
    const { layout, answer } = moving(3)
    for (let i = 0; i < 1000 && layout.isMoving; i++) { answer(); layout.step() }
    const before = Math.hypot(layout.x[0]! - layout.x[2]!, layout.y[0]! - layout.y[2]!)
    layout.setForces({ ...DEFAULTS, repel: 20 })
    for (let i = 0; i < 1000 && layout.isMoving; i++) { layout.step(); answer() }
    expect(Math.hypot(layout.x[0]! - layout.x[2]!, layout.y[0]! - layout.y[2]!)).toBeGreaterThan(before)
  })

  test('notes come back one by one in the timelapse', () => {
    const { layout, answer } = moving(3)
    answer()
    layout.clear()
    layout.add(1, { x: 7, y: 8 })
    expect([...layout.present]).toEqual([0, 1, 0])
    layout.step()
    layout.add(2, { x: 300, y: 300 })
    answer()
    expect([layout.x[2], layout.y[2]]).toEqual([300, 300])
  })

  test('ends the worker', () => {
    const { layout, port } = moving(1)
    layout.end()
    expect(port).toMatchObject({ isEnded: true, onmessage: null })
  })
})

test('the graph is over the open file until one is asked for, and stays when the last one is closed', async () => {
  const api = (async (op: string) => op === 'read' ? { text: '', version: '1' } : { name: 'z', path: '/r/z', kind: 'folder' }) as unknown as FilesApi
  const store = new FilesStore(api)
  await store.open('/r/x/a.md')
  store.showGraph({ folder: '/r/x', around: false })
  expect(store.state).toMatchObject({ graphShown: true })
  await store.rename('/r/x', { name: 'z' })
  expect(store.state.graph?.folder).toBe('/r/z')
  store.show(store.state.active!)
  expect(store.state.graphShown).toBe(false)
  await store.close(store.state.active!)
  expect(store.state.graphShown).toBe(true)
  await store.closeAll()
  expect(store.state).toMatchObject({ graph: null, graphShown: false })
})

describe('from where it is seen', () => {
  const onScreen = ({ x, y, zoom }: Stand, at: { x: number; y: number }) => [(at.x - x) * zoom, (at.y - y) * zoom].map(n => Math.round(n * 1e6) / 1e6)

  test('zooming keeps what is under the mouse, also at the limit', () => {
    const stand = { ...newStand(), x: 5, y: -3, zoom: 2 }
    const under = { x: 100 / 2 + 5, y: 40 / 2 - 3 }
    zoomAt(stand, 1.5, { x: 100, y: 40 })
    expect([stand.zoom, stand.isFitting, onScreen(stand, under)]).toEqual([3, false, [100, 40]])
    zoomAt(stand, 1000, { x: 100, y: 40 })
    expect([stand.zoom, onScreen(stand, under)]).toEqual([MAX_ZOOM, [100, 40]])
  })

  test('two fingers: what is under each goes with it', () => {
    const stand = newStand()
    pinch(stand, [{ x: -10, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 5 }, { x: 40, y: 5 }])
    expect(stand.zoom).toBe(2)
    expect([onScreen(stand, { x: -10, y: 0 }), onScreen(stand, { x: 10, y: 0 })]).toEqual([[0, 5], [40, 5]])
    // In one place they give no direction, and no zoom without end
    pinch(stand, [{ x: 0, y: 0 }, { x: 0, y: 0 }], [{ x: 0, y: 0 }, { x: 0, y: 0 }])
    expect(stand.zoom).toBe(2)
  })
})

test('the same graph: another time of making is no reason to lay it out again, another link is', () => {
  const later = { ...graph, nodes: graph.nodes.map(node => ({ ...node, created: 99 })) }
  expect(isSameGraph(graph, later)).toBe(true)
  expect(isSameGraph(graph, { ...later, links: [...graph.links.slice(1), [0, 2]] })).toBe(false)
  expect(isSameGraph(graph, { ...later, nodes: graph.nodes.with(0, note('/r/z.md')) })).toBe(false)
  expect(isSameGraph(graph, { ...later, partial: true })).toBe(false)
})
