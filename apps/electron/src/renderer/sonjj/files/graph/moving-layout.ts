/** The side of the layout that is drawn: where the notes were at the last answer of the worker. */

import type { Placed, Start, Step } from './layout-host'
import { sunflower, type Forces, type Point } from './layout'

/** What is used of a `Worker` */
export interface LayoutPort {
  postMessage(message: Start | Step): void
  onmessage: ((event: MessageEvent<Placed>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  terminate(): void
}

/** Milliseconds: a step that took longer is followed by the next at once, not with the next frame */
const FRAME = 16

const nothing = (): Omit<Step, 'held'> => ({ warm: 0, isCleared: false, added: [] })

export class MovingLayout {
  readonly x: Float64Array
  readonly y: Float64Array
  /** 0 for a note that is not there yet */
  readonly present: Uint8Array
  isMoving = true
  /** There is something to show */
  isPlaced: boolean
  private held: Step['held'] = null
  private changes = nothing()
  private isAsked = true
  private askedAt = 0

  /** `known`: where notes were before. With any of them, all is shown from the start. */
  constructor(private readonly port: LayoutPort, count: number, links: ReadonlyArray<readonly [number, number]>, forces: Forces,
    known: (i: number) => Point | undefined, settle: { known: number; fresh: number }, private readonly onPlaced: () => void, onFailed: () => void) {
    this.isPlaced = false
    this.x = new Float64Array(count)
    this.y = new Float64Array(count)
    this.present = new Uint8Array(count).fill(1)
    for (let i = 0; i < count; i++) {
      const place = known(i)
      if (place) this.isPlaced = true
      const { x, y } = place ?? sunflower(i)
      this.x[i] = x
      this.y[i] = y
    }
    // Nothing would come any more
    port.onerror = () => {
      this.end()
      onFailed()
    }
    port.onmessage = ({ data }) => this.placed(data)
    const { center, repel, link, distance } = forces
    port.postMessage({ links: Int32Array.from(links.flat()), x: this.x, y: this.y, forces: { center, repel, link, distance }, settle: this.isPlaced ? settle.known : settle.fresh })
  }

  /** Ask for the next step, unless one is on its way. */
  step() {
    if (this.isAsked || !this.isMoving) return
    this.isAsked = true
    this.askedAt = performance.now()
    this.port.postMessage({ ...this.changes, held: this.held })
    this.changes = nothing()
  }

  setForces(forces: Forces) {
    this.changes.forces = forces
    this.isMoving = true
  }

  hold(note: number, { x, y }: Point) {
    this.held = { note, x, y }
    this.x[note] = x
    this.y[note] = y
    this.warm(0.3)
  }

  release() {
    this.held = null
  }

  clear() {
    this.present.fill(0)
    this.changes = { ...nothing(), forces: this.changes.forces, isCleared: true }
    this.isMoving = true
  }

  add(note: number, { x, y }: Point) {
    this.present[note] = 1
    this.x[note] = x
    this.y[note] = y
    this.changes.added.push({ note, x, y })
    this.warm(0.5)
  }

  end() {
    this.port.onmessage = this.port.onerror = null
    this.port.terminate()
  }

  private warm(heat: number) {
    this.changes.warm = Math.max(this.changes.warm, heat)
    this.isMoving = true
  }

  private placed({ x, y, isMoving }: Placed) {
    this.isAsked = false
    this.isPlaced = true
    this.x.set(x)
    this.y.set(y)
    // Newer than the answer: what the user did while it was on its way
    const { added, warm, forces, isCleared } = this.changes
    for (const newer of this.held ? [...added, this.held] : added) {
      this.x[newer.note] = newer.x
      this.y[newer.note] = newer.y
    }
    this.isMoving = isMoving || warm > 0 || !!forces || isCleared
    if (this.askedAt > 0 && performance.now() - this.askedAt > FRAME) this.step()
    this.onPlaced()
  }
}
