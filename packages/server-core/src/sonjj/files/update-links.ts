/** Links that would lead elsewhere, or nowhere, once a file or folder has another name. */

import { stat } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { isWithin } from '../shared/trash'
import { LinkFinder, linksIn, type Link } from './links'
import { noteTexts } from './notes'
import { belowRoot, comparable, spelled } from './resolve-link'

export interface NoteChange {
  /** The note before anything is renamed, from the root */
  note: string
  /** After it is */
  moved: string
  before: string
  after: string
  /** Links changed */
  links: number
  /** Links that cannot be written for the new name */
  impossible: number
}

/** What may not stand in a `[[ ]]` */
const NOT_IN_WIKI = /[[\]|#^\n]/

const withoutMd = (path: string) => path.replace(/\.md$/i, '')

const encoded = (path: string, bracketed: boolean) =>
  path.replace(bracketed ? /[%#?<>]/g : /[\s%#?<>()\\]/g, char =>
    char === '(' ? '%28' : char === ')' ? '%29' : encodeURIComponent(char))

/** The same link for the file's new path, in the way it was written; null when there is none. */
function rewritten(link: Link, was: string, root: string, note: string, movedNote: string, file: string, finder: LinkFinder): string | null {
  const hadExtension = comparable(was).endsWith(comparable(posix.basename(link.target)))
  const forms = (path: string) => hadExtension ? [path] : [withoutMd(path), path]
  const leads = (target: string) => finder.find(movedNote, { target, byPath: link.byPath }) === file

  if (!link.byPath) {
    const paths = [...link.target.includes('/') ? [] : [posix.basename(file)], file.slice(1)].flatMap(forms)
    const target = paths.find(path => !NOT_IN_WIKI.test(path) && leads(path))
    // In YAML it would end the value
    return target && !(/["']/.test(link.before) && target.includes(link.before)) ? target : null
  }

  const isBelow = (folder: string) => [link.target, `${link.target}.md`].some(name => comparable(posix.join(folder, name)) === comparable(was))
  const relative = posix.relative(posix.dirname(movedNote), file)
  const fromNote = link.target.startsWith('./') && !relative.startsWith('../') ? `./${relative}` : relative
  const paths = link.target.startsWith(`${root}/`) ? [root + file]
    : link.target.startsWith('/') ? [file]
    : isBelow(posix.dirname(note)) ? [fromNote]
    : [file.slice(1), fromNote]
  const target = paths.flatMap(forms).find(leads)
  return target === undefined ? null : encoded(target, link.bracketed)
}

const isThere = (path: string) => stat(path).then(() => true, () => false)

/**
 * The same for an ordinary link to what is not in the list of files: a folder, or something hidden. Undefined when the link
 * still leads there, or never led to anything.
 */
async function rewrittenPlace(link: Link, root: string, note: string, movedNote: string, from: string, move: (path: string) => string): Promise<string | undefined> {
  const isFull = link.target === root || link.target.startsWith(`${root}/`)
  const wanted = isFull ? link.target.slice(root.length) || '/' : link.target
  const isFromRoot = wanted.startsWith('/')
  /** From the root, without a slash at the end; null when that is out of it */
  const below = (folder: string) => {
    const path = posix.join(folder.slice(1), wanted)
    return path === '..' || path.startsWith('../') ? null : posix.join('/', path).replace(/(?<=.)\/+$/, '')
  }
  for (const folder of isFromRoot ? ['/'] : [posix.dirname(note), '/']) {
    const place = below(folder)
    // Most links have nothing to do with it, and need no look at the disk
    if (place === null || (note === movedNote && !isWithin(comparable(place), comparable(from)))) continue
    if (!await isThere(join(root, place)) && !await isThere(join(root, `${place}.md`))) continue
    const file = move(belowRoot(root, await spelled(join(root, place), root)))
    const isFromNote = !isFromRoot && folder !== '/'
    if (comparable(below(isFromNote ? posix.dirname(movedNote) : '/') ?? '') === comparable(file)) return undefined
    const relative = posix.relative(posix.dirname(movedNote), file) || '.'
    const path = isFull ? root + file
      : isFromRoot ? file
      : !isFromNote && posix.dirname(note) !== '/' ? file.slice(1)
      : link.target.startsWith('./') && relative !== '.' && !relative.startsWith('../') ? `./${relative}` : relative
    return encoded(link.target.endsWith('/') ? `${path.replace(/\/+$/, '')}/` : path, link.bracketed)
  }
  return undefined
}

/**
 * The notes to change when `from` gets called `to`, both from the root. Every link leads to the file it led to before:
 * also one the new name would take away from another file. Links that still do are left as they are.
 */
export async function linkChanges(root: string, files: string[], from: string, to: string, maxBytes: number): Promise<NoteChange[]> {
  const move = (path: string) => isWithin(path, from) ? to + path.slice(from.length) : path
  const before = new LinkFinder(root, files)
  const after = new LinkFinder(root, files.map(move))
  const changes: NoteChange[] = []
  for await (const { note, text } of noteTexts(root, files, maxBytes)) {
    const moved = move(note)
    let changed = ''
    let done = 0
    let links = 0
    let impossible = 0
    for (const link of linksIn(text)) {
      const was = before.find(note, link)
      let target: string | null | undefined
      if (was) {
        const file = move(was)
        if (after.find(moved, link) === file) continue
        target = rewritten(link, was, root, note, moved, file, after)
      } else {
        target = link.byPath ? await rewrittenPlace(link, root, note, moved, from, move) : undefined
        if (target === undefined) continue
      }
      if (target === null) {
        impossible++
        continue
      }
      changed += text.slice(done, link.from) + target
      done = link.to
      links++
    }
    if (links + impossible > 0) changes.push({ note, moved, before: text, after: changed + text.slice(done), links, impossible })
  }
  return changes
}
