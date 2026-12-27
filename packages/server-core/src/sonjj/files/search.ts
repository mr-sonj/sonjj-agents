/** Finding files by name, for the search box and for `[[` in a note. */

import { join, posix } from 'node:path'
import type { FileMatch } from '@craft-agent/shared/sonjj/files/types'
import { comparable } from './resolve-link'
import { walk } from './walk'

const MAX_RESULTS = 50

/** "Ghi chú đầu" is found as "ghi chu dau" too. */
export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('đ', 'd')

export async function searchFiles(root: string, query: string, shown?: string[]): Promise<FileMatch[]> {
  const files = await walk(root, shown)
  const wanted = plain(query.trim())
  const words = wanted.split(/\s+/)
  const ranked: Array<{ path: string; rank: number }> = []
  for (const path of files) {
    const whole = plain(path)
    const name = posix.basename(whole)
    const rank = name.startsWith(wanted) ? 0 : name.includes(wanted) ? 1 : words.every(word => whole.includes(word)) ? 2 : -1
    if (rank >= 0) ranked.push({ path, rank })
  }
  // Stable, so files closer to the root stay first
  ranked.sort((a, b) => a.rank - b.rank)

  const sameName = new Map<string, number>()
  for (const path of files) {
    const name = comparable(posix.basename(path))
    sameName.set(name, (sameName.get(name) ?? 0) + 1)
  }
  return ranked.slice(0, MAX_RESULTS).map(({ path }) => {
    const name = posix.basename(path)
    // The name is enough when no other file has it
    const link = (sameName.get(comparable(name)) === 1 ? name : path.slice(1)).replace(/\.md$/i, '')
    return { name, path: join(root, path), folder: posix.dirname(path).slice(1), link: /[[\]|#^]/.test(link) ? null : link }
  })
}
