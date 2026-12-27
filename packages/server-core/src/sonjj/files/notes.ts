/** The text of every note in a list of files, and when it was made. */

import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

const AT_ONCE = 32

export const isNote = (path: string) => /\.(md|mdx|markdown)$/i.test(path)

/** In the order given, paths from the root. Those that are gone, too large or not to be read are left out, and so are those `mayRead` says no to. */
export async function* noteTexts(root: string, files: string[], maxBytes: number, mayRead?: (path: string) => Promise<boolean>): AsyncGenerator<{ note: string; text: string; created: number }> {
  const notes = files.filter(isNote)
  for (let i = 0; i < notes.length; i += AT_ONCE) {
    const texts = await Promise.all(notes.slice(i, i + AT_ONCE).map(async note => {
      const path = join(root, note)
      try {
        if (mayRead && !await mayRead(path)) return null
        const { size, mtimeMs, birthtimeMs } = await stat(path)
        // Not every disk knows the birth time, and a copied note can be older than its file
        return size > maxBytes ? null : { note, text: await readFile(path, 'utf8'), created: Math.min(birthtimeMs || mtimeMs, mtimeMs) }
      } catch {
        return null
      }
    }))
    yield* texts.filter(found => found !== null)
  }
}
