/** The text of every note in a list of files. */

import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

const AT_ONCE = 32

export const isNote = (path: string) => /\.(md|mdx|markdown)$/i.test(path)

/** In the order given, paths from the root. Those that are gone, too large or not to be read are left out. */
export async function* noteTexts(root: string, files: string[], maxBytes: number): AsyncGenerator<{ note: string; text: string }> {
  const notes = files.filter(isNote)
  for (let i = 0; i < notes.length; i += AT_ONCE) {
    const texts = await Promise.all(notes.slice(i, i + AT_ONCE).map(async note => {
      const path = join(root, note)
      try {
        return (await stat(path)).size > maxBytes ? null : { note, text: await readFile(path, 'utf8') }
      } catch {
        return null
      }
    }))
    yield* texts.filter(found => found !== null)
  }
}
