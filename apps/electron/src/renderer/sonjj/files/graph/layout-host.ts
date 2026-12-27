/** The side of the layout that does the work: in a worker, for the app not to wait for it. */

import { Layout, type Forces } from './layout'

export interface Start {
  /** Two places for each link */
  links: Int32Array
  x: Float64Array
  y: Float64Array
  forces: Forces
  /** Milliseconds to move before anything is shown */
  settle: number
}

/** One step, after what has changed since the last one. */
export interface Step {
  forces?: Forces
  /** The note the user holds, and where */
  held: { note: number; x: number; y: number } | null
  warm: number
  /** Everything goes, to come back one by one */
  isCleared: boolean
  added: Array<{ note: number; x: number; y: number }>
}

export interface Placed { x: Float64Array; y: Float64Array; isMoving: boolean }

/** Takes the start, then steps, and answers each with where the notes are. */
export function layoutHost(answer: (placed: Placed) => void) {
  let layout: Layout | null = null
  return (message: Start | Step) => {
    if ('links' in message) {
      const { links, x, y, forces, settle } = message
      const pairs = Array.from({ length: links.length / 2 }, (_, i) => [links[2 * i]!, links[2 * i + 1]!] as const)
      layout = new Layout(x.length, pairs, forces, i => ({ x: x[i]!, y: y[i]! }))
      layout.settle(settle)
    } else if (layout) {
      const { forces, held, warm, isCleared, added } = message
      if (forces) layout.setForces(forces)
      if (isCleared) layout.present.fill(0)
      for (const { note, x, y } of added) {
        layout.place(note, x, y)
        layout.present[note] = 1
      }
      layout.held = held && held.note
      if (held) layout.place(held.note, held.x, held.y)
      layout.warm(warm)
      if (layout.isMoving) layout.tick()
    }
    // Copies: what is sent from a worker is gone here
    if (layout) answer({ x: layout.x.slice(), y: layout.y.slice(), isMoving: layout.isMoving })
  }
}
