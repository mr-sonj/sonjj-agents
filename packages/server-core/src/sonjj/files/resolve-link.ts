/** Finding the file a link names. */

import { readdir, stat } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, normalize, posix, relative, sep } from 'node:path'
import { isWithin } from '../shared/trash'
import { walk } from './walk'

/** macOS may keep "é" as two characters, and links are typed without minding case. */
export const comparable = (path: string) => path.normalize('NFC').toLowerCase()

/** `path` as the disk spells it: links do not mind case, and one file must have one path. */
export async function spelled(path: string, root: string): Promise<string> {
  let folder = root
  for (const part of relative(root, path).split(sep).filter(Boolean)) {
    const items = await readdir(folder).catch((): string[] => [])
    folder = join(folder, items.includes(part) ? part : items.find(item => comparable(item) === comparable(part)) ?? part)
  }
  return folder
}

async function firstFile(paths: string[], root: string): Promise<string | null> {
  const isFile = async (path: string) => !!(await stat(path).catch(() => null))?.isFile()
  for (const path of paths) {
    if (!isWithin(path, root)) continue
    const there = await spelled(path, root)
    // Where the disk minds case, as on Linux, only the name as it is spelled there is found
    if (await isFile(there)) return there
  }
  return null
}

/** "v1.2" has an extension as far as anyone can tell, so both are tried. */
export const withExtension = (name: string) => extname(name) ? [name, `${name}.md`] : [`${name}.md`, name]

/** An ordinary link: a path from the link's own folder, else from the root; or an absolute one. */
export async function resolvePath(root: string, from: string, target: string): Promise<string | null> {
  const wanted = target.trim()
  if (!wanted) return null
  const absolute = isAbsolute(wanted) ? [normalize(wanted)] : [join(dirname(from), wanted)]
  return firstFile([...absolute, join(root, wanted)].flatMap(withExtension), root)
}

/** The path as written, from the root or from the link's own folder; else the nearest file with that name. */
export async function resolveLink(root: string, from: string, target: string, shown: string[] = []): Promise<string | null> {
  const wanted = target.trim().replace(/^\/+/, '')
  if (!wanted) return null

  const direct = await firstFile([root, dirname(from)].flatMap(base => withExtension(wanted).map(name => join(base, name))), root)
  if (direct) return direct
  if (wanted.split('/').includes('..')) return null
  const found = nearest(await walk(root, shown), belowRoot(root, from), wanted)
  return found && join(root, found)
}

/** A path from the root, as `walk` gives them. */
export const belowRoot = (root: string, path: string) => `/${relative(root, path).split(sep).join('/')}`

/** The file nearest to `from` whose path ends in `wanted`. */
export function nearest(files: string[], from: string, wanted: string): string | null {
  const endings = withExtension(wanted).map(name => `/${comparable(name)}`)
  const distance = (path: string) => posix.relative(posix.dirname(from), path).split('/').length
  let best: { path: string; rank: number; distance: number } | null = null
  for (const path of files) {
    const name = comparable(path)
    const rank = endings.findIndex(ending => name.endsWith(ending))
    if (rank < 0) continue
    const candidate = { path, rank, distance: distance(path) }
    if (!best || rank < best.rank || (rank === best.rank && candidate.distance < best.distance)) best = candidate
  }
  return best?.path ?? null
}
