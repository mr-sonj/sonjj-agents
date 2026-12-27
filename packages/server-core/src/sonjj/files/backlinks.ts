/** Which notes link to a file. */

import { join } from 'node:path'
import { LinkFinder, linksIn } from './links'
import { noteTexts } from './notes'
import { belowRoot, comparable } from './resolve-link'
import { walk } from './walk'

export async function findBacklinks(root: string, file: string, maxBytes: number, shown?: string[]): Promise<string[]> {
  const files = await walk(root, shown)
  const finder = new LinkFinder(root, files)
  const wanted = comparable(belowRoot(root, file))
  const found: string[] = []
  for await (const { note, text } of noteTexts(root, files.filter(path => comparable(path) !== wanted), maxBytes)) {
    if (linksIn(text).some(link => comparable(finder.find(note, link) ?? '') === wanted)) found.push(join(root, note))
  }
  return found
}
