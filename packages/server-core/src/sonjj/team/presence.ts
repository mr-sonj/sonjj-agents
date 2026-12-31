/**
 * Which files are being changed on the other machines.
 *
 * Every machine writes one small file inside the shared folder that nobody else writes, so it can never be in conflict.
 */

import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { EDITING, samePath } from '@craft-agent/shared/sonjj/team/ignore'

export const LASTS_MS = 60_000
/** Who has a file open for changes here: each ends its own claim, and the file is free after the last */
export type Holder = 'person' | 'agent'
const MAX_BYTES = 64 * 1024

export class Presence {
  /** File → who holds it, and until when. An app that is gone never says it stopped */
  private readonly mine = new Map<string, Map<Holder, number>>()
  private readonly heard = new Map<string, { text: string; at: number }>()
  private count = 0

  constructor(
    private readonly folder: string,
    private readonly device: string,
    private readonly name: string,
    private readonly push: (path: string) => Promise<unknown>,
    private readonly now: () => number = Date.now,
  ) {}

  private get file() {
    return `${EDITING}/${this.device.slice(0, 7)}.json`
  }

  /** Counts for a minute; whoever goes on says it again */
  async start(path: string, holder: Holder = 'person'): Promise<void> {
    const holders = this.mine.get(samePath(path))
    const until = this.now() + LASTS_MS
    if (holders) return void holders.set(holder, until)
    this.mine.set(samePath(path), new Map([[holder, until]]))
    await this.tell()
  }

  /** True when nobody here has it any more */
  async end(path: string, holder: Holder = 'person'): Promise<boolean> {
    const holders = this.mine.get(samePath(path))
    if (!holders?.delete(holder)) return !holders
    if (holders.size) return false
    this.mine.delete(samePath(path))
    await this.tell()
    return true
  }

  /** Called every 20 seconds; without it the others stop believing it after a minute */
  async renew(): Promise<void> {
    if (!this.mine.size) return
    for (const [path, holders] of this.mine) {
      for (const [holder, until] of holders) if (until <= this.now()) holders.delete(holder)
      if (!holders.size) this.mine.delete(path)
    }
    await this.tell()
  }

  async forget(): Promise<void> {
    this.mine.clear()
    await rm(join(this.folder, this.file), { force: true })
  }

  private async tell(): Promise<void> {
    // The folder may have been moved away: do not bring it back
    if (!existsSync(this.folder)) return
    const folder = join(this.folder, EDITING)
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, '.gitignore'), '*\n')
    await writeFile(join(this.folder, this.file), JSON.stringify({ name: this.name, files: [...this.mine.keys()], count: ++this.count }))
    await this.push(this.file)
  }

  /** File → who is changing it. The clocks of two machines differ, so only the time it arrived counts. */
  async others(): Promise<Map<string, string>> {
    const found = new Map<string, string>()
    const folder = join(this.folder, EDITING)
    for (const file of await readdir(folder).catch(() => [])) {
      if (!/^[A-Z2-7]{7}\.json$/.test(file) || file.startsWith(this.device.slice(0, 7))) continue
      const text = await readFile(join(folder, file), 'utf8').catch(() => '')
      if (!text || text.length > MAX_BYTES) continue
      const last = this.heard.get(file)
      if (last?.text !== text) this.heard.set(file, { text, at: this.now() })
      else if (this.now() - last.at > LASTS_MS) continue
      try {
        const { name, files } = JSON.parse(text) as { name: unknown; files: unknown }
        if (typeof name !== 'string' || !Array.isArray(files)) continue
        for (const path of files) if (typeof path === 'string') found.set(samePath(path), name.slice(0, 60))
      } catch {
        // Half written, or not ours
      }
    }
    return found
  }
}
