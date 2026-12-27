/** One open file: its text, and saving it without losing what someone else wrote to it meanwhile. */

import type { FileVersion } from '@craft-agent/shared/sonjj/files/types'
import type { FilesApi } from './api'

export const SAVE_DELAY_MS = 1000

/** `conflict`: the file on disk is not the one this text started from. Saving waits for the user to choose. */
export type SaveProblem =
  | { kind: 'conflict' }
  /** Could not be written */
  | { kind: 'error'; message: string }
  /** Changed on disk, and the new text could not be read */
  | { kind: 'load'; message: string }

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error)

/** The heading a link asked for, `index` telling apart those of the same name, or text that was found. `line` from 1. */
export type Place = { heading: string; index?: number } | { line: number; column: number; length: number }

export interface OpenFileState {
  path: string
  text: string
  /** Goes up when the text comes from disk instead of the editor */
  loads: number
  dirty: boolean
  problem: SaveProblem | null
  /** Where to go in the text; a new object each time */
  goTo: Place | null
}

export class OpenFile {
  private saved: string
  private timer: ReturnType<typeof setTimeout> | undefined
  private saving: Promise<boolean> | null = null
  private closed = false
  private listeners = new Set<() => void>()
  state: OpenFileState

  constructor(
    path: string,
    text: string,
    private version: FileVersion,
    private readonly api: FilesApi,
    private readonly delay = SAVE_DELAY_MS,
  ) {
    this.saved = text
    this.state = { path, text, loads: 0, dirty: false, problem: null, goTo: null }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getState = () => this.state

  private update(change: Partial<OpenFileState>) {
    this.state = { ...this.state, ...change }
    this.listeners.forEach(listener => listener())
  }

  edit(text: string) {
    const dirty = text !== this.saved
    // Back at what is saved: nothing is left that failed to save
    this.update({ text, dirty, problem: !dirty && this.state.problem?.kind === 'error' ? null : this.state.problem })
    clearTimeout(this.timer)
    if (this.state.dirty) this.timer = setTimeout(() => void this.save(), this.delay)
  }

  /** Save now. True when the disk has everything typed. */
  async save(): Promise<boolean> {
    clearTimeout(this.timer)
    if (this.saving) {
      // One write at a time; what was typed during it goes in the next
      await this.saving
      return this.save()
    }
    if (this.closed || !this.state.dirty) return !this.state.dirty
    if (this.state.problem?.kind === 'conflict') return false
    return this.write(this.version)
  }

  /** Put this text on disk, whatever is there. */
  async overwrite(): Promise<boolean> {
    clearTimeout(this.timer)
    if (this.saving) await this.saving
    return this.write(null)
  }

  private async write(version: FileVersion | null): Promise<boolean> {
    this.saving = this.writeOnce(version)
    try {
      return await this.saving
    } finally {
      this.saving = null
    }
  }

  private async writeOnce(version: FileVersion | null): Promise<boolean> {
    const { path, text } = this.state
    try {
      const result = await this.api('write', { path, text, version })
      if ('conflict' in result) {
        this.update({ problem: { kind: 'conflict' } })
        return false
      }
      this.version = result.version
      this.saved = text
      this.update({ dirty: this.state.text !== text, problem: null })
      return !this.state.dirty
    } catch (error) {
      this.update({ problem: { kind: 'error', message: messageOf(error) } })
      return false
    }
  }

  /** Take the text on disk, dropping what is typed here. */
  async reload(): Promise<void> {
    clearTimeout(this.timer)
    if (this.saving) await this.saving
    await this.load()
  }

  /** The text on disk, empty when the file is gone. Changes nothing here. */
  async onDisk(): Promise<string> {
    const { path } = this.state
    const [version] = await this.api('stat', { paths: [path] })
    if (version === null) return ''
    const content = await this.api('read', { path })
    if ('unreadable' in content) throw new Error(content.unreadable)
    return content.text
  }

  private async load(): Promise<void> {
    const before = this.state.text
    try {
      const content = await this.api('read', { path: this.state.path })
      if ('unreadable' in content) throw new Error(content.unreadable)
      if (this.state.text !== before) {
        // Typed while it was read: neither text may be dropped
        this.update({ problem: { kind: 'conflict' } })
        return
      }
      this.version = content.version
      this.saved = content.text
      this.update({ text: content.text, dirty: false, problem: null, loads: this.state.loads + 1 })
    } catch (error) {
      this.update({ problem: { kind: 'load', message: messageOf(error) } })
    }
  }

  /** Try again what failed. What was typed since a failed read is saved, or found in conflict, never dropped. */
  async retry(): Promise<void> {
    if (this.state.problem?.kind === 'load' && !this.state.dirty) await this.reload()
    else await this.save()
  }

  /** What the disk has now. 'gone': removed there, and there is nothing here to keep. */
  async seenOnDisk(version: FileVersion | null): Promise<'gone' | void> {
    if (this.saving) return
    if (version === this.version) {
      // The server answers again, so what could not be saved may be now
      if (this.state.problem?.kind === 'error') await this.save()
      // Put back as it was
      else if (this.state.problem?.kind === 'load') this.update({ problem: null })
      return
    }
    if (this.state.dirty) this.update({ problem: { kind: 'conflict' } })
    else if (version === null) return 'gone'
    else await this.load()
  }

  goTo(place: Place) {
    this.update({ goTo: { ...place } })
  }

  moveTo(path: string) {
    this.update({ path })
  }

  /** No saving from here on. */
  close() {
    this.closed = true
    clearTimeout(this.timer)
  }
}
