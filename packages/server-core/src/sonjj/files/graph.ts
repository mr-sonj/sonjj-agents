/** Every note, what else belongs to them, and the links between it all. */

import { join, posix } from 'node:path'
import type { GraphNode, NoteGraph } from '@craft-agent/shared/sonjj/files/types'
import { LinkFinder, linksIn } from './links'
import { isNote, noteTexts } from './notes'
import { comparable } from './resolve-link'
import { tagsIn } from './search-text'
import { walkAll } from './walk'

/** Shown without a link to them too; any other file only when a note leads to it */
const ATTACHMENT = /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|m4a|ogg|flac|3gp|mp4|webm|mov|mkv|ogv|canvas)$/i

/** `mayRead`: false for a file the app never opens. It is there by its name, as in the tree, without what is in it. */
export async function noteGraph(root: string, maxBytes: number, mayRead: (path: string) => Promise<boolean>, shown?: string[]): Promise<NoteGraph> {
  const { files, partial } = await walkAll(root, shown)
  const finder = new LinkFinder(root, files)
  const nodes: GraphNode[] = []
  const places = new Map<string, number>()
  const placeOf = (kind: GraphNode['kind'], path: string): number => {
    const key = `${kind}:${kind === 'tag' || kind === 'missing' ? comparable(path) : path}`
    let place = places.get(key)
    if (place === undefined) {
      place = nodes.push({ kind, path: kind === 'note' || kind === 'file' ? join(root, path) : path }) - 1
      places.set(key, place)
    }
    return place
  }
  for (const file of files) {
    if (isNote(file)) placeOf('note', file)
    else if (ATTACHMENT.test(file)) placeOf('file', file)
  }

  const links = new Map<string, [number, number]>()
  for await (const { note, text, created } of noteTexts(root, files, maxBytes, mayRead)) {
    const from = placeOf('note', note)
    nodes[from]!.created = created
    const add = (to: number) => { if (to !== from) links.set(`${from} ${to}`, [from, to]) }
    for (const link of linksIn(text)) {
      const found = finder.find(note, link)
      if (found) add(placeOf(isNote(found) ? 'note' : 'file', found))
      // An ordinary link may lead to a folder, or out of the root
      else if (!link.byPath || (isNote(link.target) && !link.target.includes('..'))) {
        add(placeOf('missing', (link.byPath ? posix.normalize(link.target) : link.target).replace(/\.md$/i, '')))
      }
    }
    for (const { tag } of tagsIn(text)) add(placeOf('tag', tag))
  }
  return { root, nodes, links: [...links.values()], ...(partial && { partial }) }
}
