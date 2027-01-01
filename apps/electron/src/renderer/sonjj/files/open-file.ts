/** One open file: its text, and saving it without losing what someone else wrote to it meanwhile. */

import type { FileVersion } from '@craft-agent/shared/sonjj/files/types'
import { withListsOf } from '@craft-agent/shared/sonjj/file-lists/regions'
import { merge3, type Earlier } from '@craft-agent/shared/sonjj/team/merge'
import type { FilesApi } from './api'

export const SAVE_DELAY_MS = 1000
/** In a shared folder, how long what was typed here may still lose to what somebody else wrote at the same time */
const RECENT_MS = 10_000
const REMEMBERED = 40
/** How long the computer that merges both gets, before the text put together here is written */
const MERGE_MS = 4000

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
  /** The last write found another text on disk, and both are together now */
  private merged = false
  /** In a shared folder: a text both sides started from, and what either had since */
  private start: string
  private earlier: Earlier = { ours: [], theirs: [] }
  private movedAt = 0
  private listeners = new Set<() => void>()
  state: OpenFileState

  constructor(
    path: string,
    text: string,
    private version: FileVersion,
    private readonly api: FilesApi,
    private readonly delay = SAVE_DELAY_MS,
    /** Others write to this file from their own computers */
    private readonly isShared: () => boolean = () => false,
  ) {
    this.saved = text
    this.start = text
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
    if (this.state.dirty) this.timer = setTimeout(() => void this.autosave(), this.delay)
  }

  /** With somebody else in the file, the owner's computer writes what both type */
  private async autosave(): Promise<void> {
    const { path, text, dirty, problem } = this.state
    if (this.isShared() && dirty && !this.saving && problem?.kind !== 'conflict') {
      const isSent = await this.api('teamDraft', { path, base: this.saved, text }).catch(() => false)
      if (isSent) {
        this.moved(text)
        clearTimeout(this.timer)
        // Until it comes back merged. By then the other person may be gone, and it is written here
        if (!this.closed && this.state.dirty) this.timer = setTimeout(() => void this.autosave(), this.state.text === text ? MERGE_MS : this.delay)
        return
      }
    }
    await this.save()
  }

  /** The files are about to be changed on purpose, back to an older text too: what comes then is not behind, it counts */
  forgetRecent() {
    this.movedAt = 0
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
    // Put together with what somebody else wrote meanwhile, it goes to disk now: who asks may be about to close it
    for (let more = 3; ; more--) {
      this.merged = false
      if (await this.write(this.version)) return true
      if (!this.merged || more === 0 || this.closed || !this.state.dirty) return !this.state.dirty
      clearTimeout(this.timer)
    }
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
        // Written again soon, against the text it has now
        this.merged = await this.mergeDisk()
        if (!this.merged) this.update({ problem: { kind: 'conflict' } })
        return !this.state.dirty
      }
      this.version = result.version
      this.moved(text)
      this.saved = text
      this.update({ dirty: this.state.text !== text, problem: null })
      return !this.state.dirty
    } catch (error) {
      this.update({ problem: { kind: 'error', message: messageOf(error) } })
      return false
    }
  }

  /** After a while without changes everyone has the same text, and that is the new start */
  private moved(ours: string, theirs?: string) {
    if (Date.now() - this.movedAt > RECENT_MS) {
      this.start = this.saved
      this.earlier = { ours: [], theirs: [] }
    }
    this.movedAt = Date.now()
    this.earlier.ours = [...this.earlier.ours, ours].slice(-REMEMBERED)
    if (theirs !== undefined) this.earlier.theirs = [...this.earlier.theirs, theirs].slice(-REMEMBERED)
  }

  /**
   * What is typed here together with a text from disk. When two people type in a shared file, the text that
   * arrives can be behind what was saved here, or be without it until both are merged: it stays in sight.
   */
  private together(disk: string): string | null {
    const { text } = this.state
    const isRecent = this.isShared() && Date.now() - this.movedAt <= RECENT_MS
    const merged = isRecent ? merge3(this.start, text, disk, this.earlier) : merge3(this.saved, text, disk)
    // The app itself wrote a list of notes, right where one is typing
    return merged ?? withListsOf(this.saved, text, disk)
  }

  private take({ text, version }: { text: string; version: FileVersion }, ours: string) {
    this.moved(ours, text)
    this.version = version
    this.saved = text
  }

  /** Both texts in one, when they changed different lines. False, with nothing changed, when they did not. */
  private async mergeDisk(): Promise<boolean> {
    const { text } = this.state
    const content = await this.api('read', { path: this.state.path }).catch(() => null)
    if (!content || 'unreadable' in content || this.state.text !== text) return false
    const merged = this.together(content.text)
    if (merged === null) return false
    this.take(content, merged)
    clearTimeout(this.timer)
    const dirty = merged !== content.text
    this.update({ text: merged, dirty, problem: null, loads: this.state.loads + 1 })
    if (dirty && !this.closed) this.timer = setTimeout(() => void this.autosave(), this.delay)
    return true
  }

  /** Take the text on disk, dropping what is typed here. */
  async reload(): Promise<void> {
    clearTimeout(this.timer)
    if (this.saving) await this.saving
    await this.load(false)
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

  private async load(keepsRecent = true): Promise<void> {
    const before = this.state.text
    try {
      const content = await this.api('read', { path: this.state.path })
      if ('unreadable' in content) throw new Error(content.unreadable)
      if (this.state.text !== before) {
        // Typed while it was read: neither text may be dropped
        this.update({ problem: { kind: 'conflict' } })
        return
      }
      // With nothing unsaved here, the text from before the last changes means that somebody took them back
      const isBack = content.text === this.start && !this.state.dirty
      const text = keepsRecent && !isBack ? this.together(content.text) ?? content.text : content.text
      this.take(content, text)
      const dirty = text !== content.text
      this.update({ text, dirty, problem: null, loads: this.state.loads + 1 })
      if (dirty && !this.closed) this.timer = setTimeout(() => void this.autosave(), MERGE_MS)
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
    if (this.state.dirty) {
      if (version === null || !await this.mergeDisk()) this.update({ problem: { kind: 'conflict' } })
    } else if (version === null) return 'gone'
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
