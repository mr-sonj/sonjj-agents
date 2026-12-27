/** The searches of the graph: `path:`, `file:` and `tag:`, words of the name, `"with spaces"`, `-not`, and `OR`. */

import { nameOf } from '../paths'

export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase()

export interface Searched {
  /** From the root */
  path: string
  /** Without the `#` */
  tags: string[]
}

const TERM = /(-?)(?:(path|file|tag):)?(?:"([^"]*)"?|(\S+))/gi

/** Null when nothing is asked. */
export function matcherOf(query: string): ((searched: Searched) => boolean) | null {
  const choices: Array<Array<(searched: Searched) => boolean>> = [[]]
  for (const [whole, not, field, quoted, bare] of query.matchAll(TERM)) {
    if (whole === 'OR') {
      choices.push([])
      continue
    }
    const wanted = plain(quoted ?? bare!).replace(/\\/g, '/')
    // Still being typed
    if (!wanted) continue
    const tag = wanted.replace(/^#/, '')
    const holds = ({ path, tags }: Searched) => {
      switch (field?.toLowerCase()) {
        case 'path': return plain(path).replace(/\\/g, '/').includes(wanted.replace(/^\//, ''))
        case 'tag': return tags.map(plain).some(known => known === tag || known.startsWith(`${tag}/`))
        default: return plain(nameOf(path)).includes(wanted)
      }
    }
    choices.at(-1)!.push(not ? searched => !holds(searched) : holds)
  }
  const asked = choices.filter(terms => terms.length > 0)
  return asked.length === 0 ? null : searched => asked.some(terms => terms.every(term => term(searched)))
}
