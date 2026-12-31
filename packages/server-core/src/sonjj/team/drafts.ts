/**
 * Two people typing in one file.
 *
 * Both writing it would be a conflict with every save. So while somebody else is in the file, a guest's machine
 * sends what is typed in a small file of its own, and only the owner's machine writes the file itself.
 */

import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { EDITING, samePath } from '@craft-agent/shared/sonjj/team/ignore'
import { merge3, type Earlier } from '@craft-agent/shared/sonjj/team/merge'
import { replaceFile } from '../files/replace-file'
import { readText, type Item } from './conflicts'

const MAX_CHARS = 512 * 1024
const MAX_BYTES = 8 * 1024 * 1024
const REMEMBERED = 40
const NAME = /^[A-Z2-7]{7}\.text\.json$/

const add = (texts: string[], ...more: string[]) => { for (const text of more) if (!texts.includes(text)) texts.push(text); texts.splice(0, texts.length - REMEMBERED) }

export class Drafts {
  private sent: string | null = null
  private count = 0
  private readonly heard = new Map<string, string>()
  private readonly earlier = new Map<string, Earlier>()
  private started = false

  constructor(private readonly folder: string, private readonly device: string, private readonly push: (path: string) => Promise<unknown>, private readonly wrote: (path: string, text: string) => Promise<unknown> = async () => {}) {}

  private get file() {
    return `${EDITING}/${this.device.slice(0, 7)}.text.json`
  }

  /** `base`: the text of the file this was typed into. False when it is too long to send this way. */
  async send(path: string, base: string, text: string): Promise<boolean> {
    if (base.length + text.length > MAX_CHARS || !existsSync(this.folder)) return false
    await mkdir(join(this.folder, EDITING), { recursive: true })
    this.sent = samePath(path)
    // `count`: the same text sent again is looked at again
    await writeFile(join(this.folder, this.file), JSON.stringify({ path: this.sent, base, text, count: `${Date.now()}-${++this.count}` }))
    await this.push(this.file)
    return true
  }

  async end(path?: string): Promise<void> {
    if (this.sent === null || (path !== undefined && this.sent !== samePath(path))) return
    this.sent = null
    await rm(join(this.folder, this.file), { force: true })
    await this.push(this.file)
  }

  /** On the owner's machine. `items`: only files that are shared can be written to, wherever a draft points. */
  async take(items: Item[]): Promise<void> {
    const folder = join(this.folder, EDITING)
    const files = (await readdir(folder).catch(() => [])).filter(name => NAME.test(name) && !name.startsWith(this.device.slice(0, 7)))
    for (const file of this.heard.keys()) if (!files.includes(file)) this.heard.delete(file)
    for (const key of this.earlier.keys()) if (!files.includes(key.slice(0, key.indexOf('/')))) this.earlier.delete(key)
    for (const file of files) {
      const size = await stat(join(folder, file)).then(stats => stats.size, () => Infinity)
      const raw = size > MAX_BYTES ? '' : await readFile(join(folder, file), 'utf8').catch(() => '')
      if (!raw || this.heard.get(file) === raw) continue
      this.heard.set(file, raw)
      // Left from before this app started: maybe merged long ago. Who still types sends it again
      if (this.started) await this.merge(file, raw, items)
    }
    this.started = true
  }

  private async merge(file: string, raw: string, items: Item[]): Promise<void> {
    let draft: { path: unknown; base: unknown; text: unknown }
    try { draft = JSON.parse(raw) } catch { return }
    const { path, base, text } = draft ?? {}
    if (typeof path !== 'string' || typeof base !== 'string' || typeof text !== 'string') return
    const item = items.find(({ path: known }) => samePath(known) === samePath(path))
    if (!item) return
    const target = join(this.folder, item.path)
    const now = await readText(target)
    if (now === null) return
    const key = `${file}/${item.path}`
    const earlier = this.earlier.get(key) ?? { ours: [], theirs: [] }
    this.earlier.set(key, earlier)
    const merged = merge3(base, now, text, earlier)
    add(earlier.ours, base, now)
    // The same line in two ways: their editor asks them
    if (merged === null) return
    add(earlier.theirs, text)
    if (merged !== now && await replaceFile(target, merged, async () => await readText(target) === now)) {
      add(earlier.ours, merged)
      await this.wrote(item.path, merged)
      await this.push(item.path)
    }
  }
}
