/** Which notes link to a file. */

import { readFile, stat } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { belowRoot, comparable, nearest, withExtension } from './resolve-link'
import { walk } from './walk'

const AT_ONCE = 32

const CODE = /^ {0,3}(`{3,}|~{3,})[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|(?![\s\S]))|(`+)(?!`)[^\n]*?[^`\n]\2(?!`)/gm
const LINK = /\[\[([^[\]\n]+)\]\]|\]\((?:<([^>\n]+)>|([^)\s]+))[^)\n]*\)/g

interface Link { target: string; byPath: boolean }

function linksIn(text: string): Link[] {
  return [...text.replace(CODE, '').matchAll(LINK)].flatMap(([, wiki, bracketed, bare]): Link[] => {
    if (wiki !== undefined) return [{ target: wiki.split(/\\?\|/)[0]!.split('#')[0]!.trim().replace(/^\/+/, ''), byPath: false }]
    const url = (bracketed ?? bare)!
    if (/^([a-z][a-z\d+.-]*:|\/\/|#)/i.test(url)) return []
    const path = url.split(/[?#]/)[0]!
    try {
      return [{ target: decodeURIComponent(path), byPath: true }]
    } catch {
      return [{ target: path, byPath: true }]
    }
  }).filter(link => link.target !== '')
}

export async function findBacklinks(root: string, file: string, maxBytes: number, shown?: string[]): Promise<string[]> {
  const files = await walk(root, shown)
  const self = belowRoot(root, file)
  const known = new Map(files.map(path => [comparable(path), path]))
  const wanted = comparable(self)
  const wantedName = posix.basename(wanted)

  /** As `resolveLink` and `resolvePath` find it, from the list instead of the disk. */
  const leadsHere = (from: string, { target, byPath }: Link) => {
    const names = withExtension(target)
    // Most links are about another file, which the name alone tells
    if (!names.some(name => posix.basename(comparable(name)) === wantedName)) return false
    const folders = byPath ? [posix.dirname(from), '/'] : ['/', posix.dirname(from)]
    for (const path of folders.flatMap(folder => names.map(name => comparable(posix.join(folder, name))))) {
      if (known.has(path)) return path === wanted
    }
    return !byPath && !target.split('/').includes('..') && nearest(files, from, target) === known.get(wanted)
  }

  const notes = files.filter(path => /\.(md|mdx|markdown)$/i.test(path) && comparable(path) !== wanted)
  const found: string[] = []
  for (let i = 0; i < notes.length; i += AT_ONCE) {
    const linking = await Promise.all(notes.slice(i, i + AT_ONCE).map(async note => {
      const path = join(root, note)
      try {
        if ((await stat(path)).size > maxBytes) return null
        return linksIn(await readFile(path, 'utf8')).some(link => leadsHere(note, link)) ? path : null
      } catch {
        // Gone meanwhile, or not to be read
        return null
      }
    }))
    found.push(...linking.filter(path => path !== null))
  }
  return found
}
