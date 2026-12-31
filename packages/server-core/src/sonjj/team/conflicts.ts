/**
 * Merges what two people changed at the same time.
 *
 * Only the owner's machine does it: two machines merging the same files would be the next conflict.
 */

import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, copyFile, lstat, mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { EDITING, samePath } from '@craft-agent/shared/sonjj/team/ignore'
import { merge3 } from '@craft-agent/shared/sonjj/team/merge'
import type { Conflict } from '@craft-agent/shared/sonjj/team/types'
import { replaceFile } from '../files/replace-file'

const MAX_BYTES = 1024 * 1024
const NAME = /^(.*)\.sync-conflict-\d{8}-\d{6}-[A-Z2-7]{7}(\.[^./]*)?$/s

/** What Syncthing's `db/browse` lists */
export interface Entry { name: string; modTime: string; size: number; type: string; children?: Entry[] }
export interface Item { path: string; modified: number; size: number }

export function list(entries: Entry[] | null | undefined, folder = ''): Item[] {
  return (entries ?? []).flatMap(entry => {
    const path = folder + entry.name
    if (entry.type === 'FILE_INFO_TYPE_DIRECTORY') return path === '.sonjj' ? [] : list(entry.children, `${path}/`)
    return entry.type === 'FILE_INFO_TYPE_FILE' ? [{ path, modified: Date.parse(entry.modTime), size: entry.size }] : []
  })
}

export function originalOf(path: string): string | null {
  const [, name, extension = ''] = NAME.exec(basename(path)) ?? []
  if (!name) return null
  const folder = dirname(path)
  return (folder === '.' ? '' : `${folder}/`) + name + extension
}

export async function readText(path: string): Promise<string | null> {
  const stats = await lstat(path).catch(() => null)
  if (!stats?.isFile() || stats.size > MAX_BYTES) return null
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(path))
    return text.includes('\0') ? null : text
  } catch {
    return null
  }
}

export class Merger {
  private readonly kept = new Map<string, string>()
  private readonly written = new Map<string, string[]>()
  private swept = false
  private readonly unsure = new Map<string, { mark: string; since: number }>()

  /**
   * `bases` holds the last text everyone had, `versions` is where Syncthing keeps old versions.
   * `sure`: how long a text must stay the one everyone has. A person whose text lost a conflict has the
   * winner at once, and tells of the copy with the lost text a moment later.
   */
  constructor(private readonly folder: string, private readonly bases: string, private readonly versions: string, private readonly sure = 10_000, private readonly log?: (message: string, error: unknown) => void) {}

  private base(path: string) {
    return join(this.bases, createHash('sha256').update(samePath(path)).digest('hex'))
  }

  /** This machine wrote the file: a conflict copy with an earlier text of it holds nothing new */
  async wrote(path: string, written?: string): Promise<void> {
    const text = written ?? await readText(join(this.folder, path))
    if (text === null) return
    const texts = this.written.get(samePath(path)) ?? []
    this.written.delete(samePath(path))
    this.written.set(samePath(path), [...texts, text].slice(-40))
    // Only files of late: a conflict is seen within seconds
    if (this.written.size > 20) this.written.delete(this.written.keys().next().value!)
  }

  /** Whether `remember` has something to finish */
  due(now: number): boolean {
    for (const { since } of this.unsure.values()) if (now - since >= this.sure) return true
    return false
  }

  /**
   * Only when every person is connected and has everything: someone's older copy would make a newer text the
   * wrong start. And not while a conflict of the file is open: the winner is not what the loser started from.
   */
  async remember(items: Item[], time: number): Promise<void> {
    await mkdir(this.bases, { recursive: true, mode: 0o700 })
    const open = new Set(items.map(item => originalOf(item.path)))
    const there = new Set(items.map(item => item.path))
    if (!this.swept) {
      this.swept = true
      // Files that are gone
      const used = new Set(items.map(item => basename(this.base(item.path))))
      for (const name of await readdir(this.bases)) if (!used.has(name)) await rm(join(this.bases, name), { force: true })
    }
    for (const path of this.unsure.keys()) if (!there.has(path)) this.unsure.delete(path)
    for (const { path, modified, size } of items) {
      const mark = `${modified}:${size}`
      if (size > MAX_BYTES || originalOf(path) || open.has(path) || this.kept.get(path) === mark) {
        this.unsure.delete(path)
        continue
      }
      const seen = this.unsure.get(path)
      // Kept before the app was started again: it has the time of the file it came from
      const before = seen ? null : await stat(this.base(path)).catch(() => null)
      if (before?.size === size && Math.abs(before.mtimeMs - modified) <= 2) {
        this.kept.set(path, mark)
        continue
      }
      if (seen?.mark !== mark) this.unsure.set(path, { mark, since: time })
      if (seen?.mark !== mark || time - seen.since < this.sure) continue
      this.unsure.delete(path)
      const file = join(this.folder, path)
      const text = await readText(file)
      const now = await stat(file).catch(() => null)
      // Changed since Syncthing looked at it: the others do not have this text
      if (!now || now.size !== size || Math.abs(now.mtimeMs - modified) > 2) continue
      this.kept.set(path, mark)
      // A picture, or another file that cannot be merged
      if (text === null) continue
      await writeFile(this.base(path), text, { mode: 0o600 })
      await utimes(this.base(path), new Date(modified), new Date(modified))
    }
  }

  /** Where Syncthing puts old versions, with the names it gives them, so they are found the same way */
  private async keep(path: string): Promise<void> {
    const two = (value: number) => String(value).padStart(2, '0')
    const extension = extname(path)
    const at = (time: Date) => join(this.versions, `${path.slice(0, path.length - extension.length)}~${time.getFullYear()}${two(time.getMonth() + 1)}${two(time.getDate())}-${two(time.getHours())}${two(time.getMinutes())}${two(time.getSeconds())}${extension}`)
    const time = new Date()
    // Two in one second: the name has no smaller part, and the first must stay
    while (await lstat(at(time)).catch(() => null)) time.setSeconds(time.getSeconds() + 1)
    const target = at(time)
    await mkdir(dirname(target), { recursive: true })
    await copyFile(join(this.folder, path), target, constants.COPYFILE_FICLONE)
  }

  /** What a person decided. The text that goes away stays among the old versions. */
  async decide(copy: string, keep: 'original' | 'copy' | 'both', push: (path: string) => Promise<unknown>): Promise<void> {
    const original = originalOf(copy)
    if (!original) throw new Error('Not a conflict')
    const from = join(this.folder, copy)
    const to = join(this.folder, original)
    if (keep === 'both') {
      const extension = extname(original)
      const stem = original.slice(0, original.length - extension.length)
      let number = 2
      while (await lstat(join(this.folder, `${stem} (${number})${extension}`)).catch(() => null)) number++
      await rename(from, join(this.folder, `${stem} (${number})${extension}`))
      await push(`${stem} (${number})${extension}`)
    } else if (keep === 'copy') {
      if (await lstat(to).catch(() => null)) await this.keep(original)
      await rename(from, to)
      await push(original)
    } else {
      await this.keep(copy)
      await rm(from)
    }
    await push(copy)
  }

  /** Returns what a person has to decide. Files being typed in too: the editor takes in what changes on disk. */
  async settle(items: Item[], push: (path: string) => Promise<unknown>): Promise<Conflict[]> {
    const left: Conflict[] = []
    for (const { path: copy } of items) {
      const original = originalOf(copy)
      if (!original || copy.startsWith(EDITING)) continue
      try {
        if (!await this.settleOne(original, copy, push)) left.push({ original, copy })
      } catch (error) {
        // Gone meanwhile, or not writable: the other files go on, and a person sees this one while it is there
        if (await lstat(join(this.folder, copy)).catch(() => null)) {
          left.push({ original, copy })
          this.log?.(`Could not merge ${copy}`, error)
        }
      }
    }
    return left
  }

  /** False when a person has to decide */
  private async settleOne(original: string, copy: string, push: (path: string) => Promise<unknown>): Promise<boolean> {
    const from = join(this.folder, copy)
    const to = join(this.folder, original)
    // One deleted it, the other changed it: the work wins
    if (!await lstat(to).catch(() => null)) {
      await rename(from, to).catch(() => {})
      await push(copy)
      await push(original)
      return true
    }
    const [base, ours, theirs] = await Promise.all([readText(this.base(original)), readText(to), readText(from)])
    // In a conflict both changed something. A start equal to one of them is the wrong start, and would drop the other's work
    const start = base === ours || base === theirs ? null : base
    const written = this.written.get(samePath(original)) ?? []
    // Not when somebody else's text is there now: that may be what the copy is in conflict with
    const earlier = written.at(-1) === ours ? { ours: written, theirs: [] } : undefined
    const merged = ours === null || theirs === null ? null : ours === theirs ? ours : start === null ? null : merge3(start, ours, theirs, earlier)
    if (merged === null) return false
    // Before anything is kept, or every new try would keep both again
    if (merged !== ours) await access(to, constants.W_OK)
    await this.keep(copy)
    if (merged !== ours) {
      await this.keep(original)
      // Saved by someone in the meantime: next time
      if (!await replaceFile(to, merged, async () => await readText(to) === ours)) return true
      await push(original)
    }
    await rm(from)
    await push(copy)
    return true
  }
}
