/** What of the graph is shown, and the folders it is in. */

import type { GraphNode, NoteGraph } from '@craft-agent/shared/sonjj/files/types'
import { folderOf, isIn, nameOf } from '../paths'
import { matcherOf, type Searched } from './query'
import type { GraphSettings, Group } from './settings'

/** `links` are places in `nodes`, from the note with the link to what it leads to */
export type Part = Pick<NoteGraph, 'nodes' | 'links'>

export interface GraphFolder { path: string; depth: number; notes: number }

export const keyOf = ({ kind, path }: GraphNode) => `${kind}:${path}`

export const titleOf = ({ kind, path }: GraphNode) =>
  kind === 'tag' ? `#${path}` : nameOf(path).replace(/\.(md|mdx|markdown)$/i, '')

/** With a place on disk, instead of only in the text of notes */
const isFile = ({ kind }: GraphNode) => kind === 'note' || kind === 'file'

/** Whether the same is there to draw. When a note was made may differ: some programs make the file anew each time they save it. */
export const isSameGraph = (a: NoteGraph, b: NoteGraph) =>
  a.root === b.root && a.partial === b.partial && a.nodes.length === b.nodes.length && a.links.length === b.links.length
  && a.nodes.every(({ kind, path }, i) => kind === b.nodes[i]!.kind && path === b.nodes[i]!.path)
  && a.links.every(([from, to], i) => from === b.links[i]![0] && to === b.links[i]![1])

function pick(graph: Part, isWanted: (node: GraphNode, i: number) => boolean): Part {
  const places = new Map<number, number>()
  const nodes = graph.nodes.filter((node, i) => isWanted(node, i) && places.set(i, places.size))
  const links = graph.links.flatMap(([a, b]): Array<[number, number]> => places.has(a) && places.has(b) ? [[places.get(a)!, places.get(b)!]] : [])
  return { nodes, links }
}

const linked = (graph: Part) => {
  const places = new Set(graph.links.flat())
  return (i: number) => places.has(i)
}

export function neighborsOf({ nodes, links }: Part): number[][] {
  const neighbors = nodes.map(() => new Set<number>())
  for (const [a, b] of links) {
    neighbors[a]!.add(b)
    neighbors[b]!.add(a)
  }
  return neighbors.map(set => [...set])
}

/** The tags of each node, by its key; a tag has itself. */
export function tagsOf({ nodes, links }: Part): Map<string, string[]> {
  const tags = new Map<string, string[]>()
  for (const node of nodes) if (node.kind === 'tag') tags.set(keyOf(node), [node.path])
  for (const [from, to] of links) {
    if (nodes[to]!.kind !== 'tag') continue
    const key = keyOf(nodes[from]!)
    tags.set(key, [...tags.get(key) ?? [], nodes[to]!.path])
  }
  return tags
}

const searched = (node: GraphNode, root: string, tags: Map<string, string[]>): Searched =>
  ({ path: isFile(node) ? node.path.slice(root.length + 1) : node.path, tags: tags.get(keyOf(node)) ?? [] })

export function ofKinds(graph: Part, { tags, attachments, existingOnly }: Pick<GraphSettings, 'tags' | 'attachments' | 'existingOnly'>): Part {
  return pick(graph, ({ kind }) => kind === 'note' || (kind === 'tag' ? tags : kind === 'file' ? attachments : !existingOnly))
}

/** The files in a folder and below it that a search finds, with the tags and missing notes they lead to. */
export function found(graph: Part, root: string, tags: Map<string, string[]>, folder: string | null, search: string): Part {
  const matches = matcherOf(search)
  if (!folder && !matches) return graph
  const files = new Set(graph.nodes.flatMap((node, i) =>
    isFile(node) && (!folder || isIn(node.path, folder)) && (!matches || matches(searched(node, root, tags))) ? [i] : []))
  const others = new Set(graph.links.flatMap(([from, to]) => files.has(from) && !isFile(graph.nodes[to]!) ? [to] : []))
  return pick(graph, (_, i) => files.has(i) || others.has(i))
}

export const withoutOrphans = (graph: Part): Part => {
  const isLinked = linked(graph)
  return pick(graph, (_, i) => isLinked(i))
}

/** What is at most `depth` links away from a note, along links to it, from it or both. */
export function around(graph: Part, note: string, { depth, incoming, outgoing, neighborLinks }: Pick<GraphSettings, 'depth' | 'incoming' | 'outgoing' | 'neighborLinks'>): Part {
  const start = graph.nodes.findIndex(({ kind, path }) => kind === 'note' && path === note)
  if (start < 0) return { nodes: [], links: [] }
  const next: number[][] = graph.nodes.map(() => [])
  for (const [from, to] of graph.links) {
    if (outgoing) next[from]!.push(to)
    // A tag does not lead on to all others that have it
    if (incoming && graph.nodes[to]!.kind !== 'tag') next[to]!.push(from)
  }
  const steps = new Map([[start, 0]])
  const followed = new Set<string>()
  // In the order they are reached: what is added on the way is looked at too
  for (const [i, step] of steps) {
    if (step === depth) continue
    for (const to of next[i]!) {
      if (!steps.has(to)) steps.set(to, step + 1)
      if (steps.get(to) === step + 1) followed.add(`${i} ${to}`)
    }
  }
  const links = neighborLinks ? graph.links : graph.links.filter(([from, to]) =>
    (outgoing && followed.has(`${from} ${to}`)) || (incoming && followed.has(`${to} ${from}`)))
  return pick({ nodes: graph.nodes, links }, (_, i) => steps.has(i))
}

/** For each node the color of the first group it is in. */
export function colorsOf(nodes: GraphNode[], groups: Group[], root: string, tags: Map<string, string[]>): Array<string | null> {
  const matchers = groups.flatMap(({ query, color }) => {
    const matches = matcherOf(query)
    return matches ? [{ matches, color }] : []
  })
  return nodes.map(node => matchers.find(({ matches }) => matches(searched(node, root, tags)))?.color ?? null)
}

/** The nodes in the order they came to be; what is no note comes with the first that leads to it. */
export function byAge({ nodes, links }: Part): number[] {
  const ages = nodes.map(({ created }) => created ?? Infinity)
  for (const [from, to] of links) {
    if (nodes[to]!.kind !== 'note') ages[to] = Math.min(ages[to]!, ages[from]!)
  }
  return nodes.map((_, i) => i).sort((a, b) => ages[a] === ages[b] ? a - b : ages[a]! - ages[b]!)
}

const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Every folder with notes in it or below it, as the tree lists them; not the root. */
export function foldersOf({ root, nodes }: Pick<NoteGraph, 'root' | 'nodes'>): GraphFolder[] {
  const counts = new Map<string, number>()
  for (const { kind, path } of nodes) {
    if (kind !== 'note') continue
    for (let folder = folderOf(path); folder !== root && isIn(folder, root); folder = folderOf(folder)) counts.set(folder, (counts.get(folder) ?? 0) + 1)
  }
  return [...counts]
    .map(([path, notes]) => ({ path, notes, parts: path.slice(root.length).split(/[\\/]/).filter(Boolean) }))
    .sort((a, b) => {
      const at = a.parts.findIndex((part, i) => part !== b.parts[i])
      return at < 0 || b.parts[at] === undefined ? a.parts.length - b.parts.length : names.compare(a.parts[at]!, b.parts[at]!) || (a.path < b.path ? -1 : 1)
    })
    .map(({ path, notes, parts }) => ({ path, notes, depth: parts.length - 1 }))
}

/** The folders seen in a tree where only those in `expanded` are open. */
export function unfolded(folders: GraphFolder[], expanded: ReadonlySet<string>): Array<GraphFolder & { hasFolders: boolean }> {
  let closed = Infinity
  return folders.flatMap((folder, i) => {
    if (folder.depth > closed) return []
    closed = expanded.has(folder.path) ? Infinity : folder.depth
    return [{ ...folder, hasFolders: (folders[i + 1]?.depth ?? 0) > folder.depth }]
  })
}
