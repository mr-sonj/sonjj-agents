/** Keeps the lists in the notes of one folder as the files on disk are, whoever changed them: the app, an agent or another program. */

import { readFile, realpath, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { propertiesOf } from '@craft-agent/shared/sonjj/file-lists/properties'
import { MARK } from '@craft-agent/shared/sonjj/file-lists/regions'
import type { FileContent, WriteResult } from '@craft-agent/shared/sonjj/files/types'
import { isNote } from '../files/notes'
import { type Explorer, MAX_BYTES } from '../files/operations'
import { walkAll } from '../files/walk'
import { isWithin } from '../shared/trash'
import { isGitBusy } from './git-busy'
import { type Listed, type Wanted, withLists } from './blocks'

/** Folders for agents, looked in although hidden */
const LOOKED_IN = ['.agents']
const AT_ONCE = 32
/**
 * How often the same text is written again after somebody else changed it back. Two computers with the same note may not have
 * the same files, and would go on forever.
 */
const MAX_WRITES = 3

interface Known { version: string; hasList: boolean; properties: Map<string, string> }
interface Planned { version: string; text: string; writes: number }

export interface Hooks {
  /** Why a file is to be left alone now */
  refused?: (path: string) => Promise<string | null>
  written?: (path: string, text: string) => void
  failed?: (path: string, error: unknown) => void
}

export class FileLists {
  private known = new Map<string, Known>()
  private planned = new Map<string, Planned>()
  private withList = new Set<string>()

  constructor(private readonly root: string, private readonly explorer: Explorer, private readonly hooks: Hooks = {}) {}

  /** Looks for notes with a list among all of them, then does what `check` does. */
  async refresh(): Promise<void> {
    const seen = new Map<string, Known>()
    const notes = (await walkAll(this.root, LOOKED_IN)).files.filter(isNote).map(file => join(this.root, file))
    for (let i = 0; i < notes.length; i += AT_ONCE) await Promise.all(notes.slice(i, i + AT_ONCE).map(path => this.look(path, seen)))
    this.withList = new Set(notes.filter(path => seen.get(path)?.hasList))
    this.known = new Map(seen)
    await this.updateAll(seen)
  }

  /**
   * Looks only at the notes with a list, and at the files listed in them. A list is written once two looks in a row found the same:
   * files may still be arriving, or the note being typed in.
   */
  async check(): Promise<void> {
    if (this.withList.size > 0) await this.updateAll(new Map())
  }

  /** The app wrote this text: no need to wait until it is found */
  saved(path: string, text: string): void {
    if (text.includes(MARK)) this.withList.add(path)
  }

  private async updateAll(seen: Map<string, Known>): Promise<void> {
    const realRoot = await realpath(this.root)
    const plans = new Map<string, Planned>()
    for (const path of [...this.withList].sort()) {
      if (!(await this.look(path, seen))?.hasList) {
        this.withList.delete(path)
        continue
      }
      // CLAUDE.md is often a link to AGENTS.md: one note, and not one of another folder
      const real = await realpath(path).catch(() => null)
      if (!real || plans.has(real) || !isWithin(real, realRoot)) continue
      try {
        const plan = await this.update(path, real, seen)
        if (plan) plans.set(real, plan)
      } catch (error) {
        this.hooks.failed?.(path, error)
      }
    }
    this.planned = plans
  }

  /** Read again only when it changed. Null when it is gone, or not to be read. */
  private async look(path: string, seen: Map<string, Known>): Promise<Known | null> {
    const already = seen.get(path)
    if (already) return already
    try {
      const { size, mtimeMs } = await stat(path)
      const version = `${mtimeMs}-${size}`
      let known = this.known.get(path)
      if (known?.version !== version) {
        const isReadable = size <= MAX_BYTES && await this.explorer.allowed(path).then(() => true, () => false)
        const text = isReadable ? await readFile(path, 'utf8') : ''
        known = { version, hasList: text.includes(MARK), properties: propertiesOf(text) }
      }
      seen.set(path, known)
      this.known.set(path, known)
      return known
    } catch {
      return null
    }
  }

  private async update(path: string, real: string, seen: Map<string, Known>): Promise<Planned | null> {
    const content = await this.explorer.run({ op: 'read', path }) as FileContent
    if (!('text' in content)) return null
    const text = await withLists(content.text, wanted => this.listed(path, real, wanted, seen))
    const before = this.planned.get(real)
    const plan = { version: content.version, text, writes: before?.text === text ? before.writes : 0 }
    if (text === content.text || before?.text !== text || before.version !== content.version || plan.writes >= MAX_WRITES) return plan
    // A changed file could stop a rebase or a merge halfway
    if (await isGitBusy(real)) return plan
    if (await this.hooks.refused?.(real)) return plan
    const result = await this.explorer.run({ op: 'write', path, text, version: content.version }) as WriteResult
    if ('conflict' in result) return plan
    this.hooks.written?.(real, text)
    return { version: result.version, text, writes: plan.writes + 1 }
  }

  private async listed(note: string, realNote: string, { folder, deep }: Wanted, seen: Map<string, Known>): Promise<Listed[] | null> {
    const place = join(dirname(note), folder)
    if (folder.startsWith('/') || !isWithin(place, this.root)) return null
    if (!await stat(place).then(stats => stats.isDirectory(), () => false)) return null
    const files = deep
      ? (await walkAll(place)).files.map(file => file.slice(1))
      : ((await this.explorer.run({ op: 'list', path: place })) as Array<{ name: string; kind: string }>).filter(({ name, kind }) => kind === 'file' && !name.startsWith('.')).map(({ name }) => name)
    const found: Listed[] = []
    for (const file of files.filter(isNote)) {
      const path = join(place, file)
      if (path === note || await realpath(path).catch(() => null) === realNote) continue
      const known = await this.look(path, seen)
      if (known) found.push({ path: file, properties: known.properties })
    }
    return found
  }
}
