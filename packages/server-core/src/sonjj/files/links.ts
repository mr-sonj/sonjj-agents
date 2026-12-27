/** The links in a note, and the files they lead to. */

import { posix } from 'node:path'
import { comparable, nearest, withExtension } from './resolve-link'

export interface Link {
  /** The file as named in the link, decoded */
  target: string
  /** An ordinary link, a path, instead of a `[[link]]` */
  byPath: boolean
  /** Where the name stands in the text */
  from: number
  to: number
  /** What the whole link starts after: a quote, when it is a value in YAML */
  before: string
  /** `](<a path with spaces>)` */
  bracketed: boolean
}

/**
 * "```a``` b" at the start of a line is code in a line, not the start of a block.
 * Every note is read with these: none may look through the rest of a line again from each place in it, or one odd file holds up the server.
 */
const CODE = /^ {0,3}(`{3,}(?!`)(?![^\n]*`)|~{3,})[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|(?![\s\S]))|(?<!`)(`+)(?!`)[^\n]{0,10000}?[^`\n]\2(?!`)/gm
/** A path may have pairs of parentheses in it: `pic%20(1).png` */
const LINK = /\[\[([^[\]\n]+)\]\]|\]\((?:<([^<>\n]+)>|((?:[^()\s]|\([^()\s]*\))+)(?=[\s)]))[^)\n]{0,1000}\)/g

function decoded(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

/** Spaces in place of code: as long as before, for places in it to be right. */
export const withoutCode = (text: string) => text.replace(CODE, code => code.replace(/[^\n]/g, ' '))

/** Those in code are none. */
export function linksIn(text: string): Link[] {
  const prose = withoutCode(text)
  return [...prose.matchAll(LINK)].flatMap(({ 0: whole, 1: wiki, 2: bracketed, 3: bare, index }): Link[] => {
    const before = prose.charAt(prose.charAt(index - 1) === '!' ? index - 2 : index - 1)
    if (wiki !== undefined) {
      const written = wiki.split(/\\?\|/)[0]!.split('#')[0]!
      const target = written.trim().replace(/^\/+/, '')
      const from = index + 2 + written.trimEnd().length - target.length
      return target ? [{ target, byPath: false, from, to: from + target.length, before, bracketed: false }] : []
    }
    const url = (bracketed ?? bare)!
    if (/^([a-z][a-z\d+.-]*:|\/\/|#)/i.test(url)) return []
    const path = url.split(/[?#]/)[0]!
    const from = index + whole.indexOf('(') + (bracketed === undefined ? 1 : 2)
    return path ? [{ target: decoded(path), byPath: true, from, to: from + path.length, before, bracketed: bracketed !== undefined }] : []
  })
}

/** Finds what a link leads to as `resolveLink` and `resolvePath` do, from a list of files as `walk` gives it instead of the disk. */
export class LinkFinder {
  private readonly paths = new Map<string, string>()
  private readonly named = new Map<string, string[]>()
  private readonly order = new Map<string, number>()

  constructor(private readonly root: string, files: string[]) {
    files.forEach((path, i) => {
      this.paths.set(comparable(path), path)
      this.order.set(path, i)
      const name = comparable(posix.basename(path))
      const same = this.named.get(name)
      if (same) same.push(path)
      else this.named.set(name, [path])
    })
  }

  /** `from`: the note the link is in */
  find(from: string, { target, byPath }: Pick<Link, 'target' | 'byPath'>): string | null {
    const wanted = byPath && target.startsWith(`${this.root}/`) ? target.slice(this.root.length) : target
    const names = withExtension(wanted)
    const folders = !byPath ? ['/', posix.dirname(from)] : wanted.startsWith('/') ? ['/'] : [posix.dirname(from), '/']
    for (const folder of folders) {
      for (const name of names) {
        // Without the first slash, or a path that leads out of the root would stop at it
        const below = posix.join(folder.slice(1), name)
        const path = below.startsWith('../') ? undefined : this.paths.get(comparable(posix.join('/', below)))
        if (path) return path
      }
    }
    if (byPath || wanted.split('/').includes('..')) return null
    const same = names.flatMap(name => this.named.get(comparable(posix.basename(name))) ?? [])
    return nearest(same.sort((a, b) => this.order.get(a)! - this.order.get(b)!), from, wanted)
  }
}
