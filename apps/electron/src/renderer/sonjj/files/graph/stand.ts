/** From where the graph is seen: which place of it is in the middle, and how near. */

import type { Point } from './layout'

export const MIN_ZOOM = 0.05
export const MAX_ZOOM = 8

export interface Stand extends Point {
  zoom: number
  /** All of it in view, until the user moves */
  isFitting: boolean
  /** What was looked at from here */
  of: string
}

export const newStand = (of = ''): Stand => ({ x: 0, y: 0, zoom: 1, isFitting: true, of })

/** Zoom and move, for what is at `from` on the screen to come to `to`. Both are measured from its middle. */
export function zoomAt(stand: Stand, factor: number, from: Point, to: Point = from) {
  const x = from.x / stand.zoom + stand.x
  const y = from.y / stand.zoom + stand.y
  stand.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, stand.zoom * factor))
  stand.x = x - to.x / stand.zoom
  stand.y = y - to.y / stand.zoom
  stand.isFitting = false
}

/** Two fingers went from `before` to `after`: what is under them stays there. */
export function pinch(stand: Stand, before: readonly [Point, Point], after: readonly [Point, Point]) {
  const apart = ([a, b]: readonly [Point, Point]) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
  const middle = ([a, b]: readonly [Point, Point]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  zoomAt(stand, apart(after) / apart(before), middle(before), middle(after))
}
