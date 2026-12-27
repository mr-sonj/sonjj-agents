/** Where the notes stand: all push each other away, links pull together, and everything is drawn to the middle. */

import { dotSize } from './names'

const FRICTION = 0.6
const COOLING = 0.977
const COLD = 0.001
/** The sliders have wide ranges, the graph is measured by its dots: this is what one step is worth here */
const CENTER = 0.35
const REPEL = 0.22
const DISTANCE = 0.15
/** Notes right beside each other are pushed as if they were at least this far apart */
const SOFT = 6
/** Free space around each dot */
const MARGIN = 7
const STIFFNESS = 0.7
/** With fewer notes than this they push harder: else the pull to the middle would leave them on one side of what they link to */
const FEW = 100
const MAX_PUSH = 8
/** A group of notes this small for its distance counts as one */
const FAR = 0.9
const MAX_DEPTH = 32

export interface Point { x: number; y: number }

/** As the settings have them */
export interface Forces { center: number; repel: number; link: number; distance: number }

/** Spread evenly, no two in one place */
export function sunflower(i: number): Point {
  const radius = 12 * Math.sqrt(i + 0.5)
  const angle = i * Math.PI * (3 - Math.sqrt(5))
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
}

export class Layout {
  readonly x: Float64Array
  readonly y: Float64Array
  private readonly vx: Float64Array
  private readonly vy: Float64Array
  private readonly degree: Uint32Array
  /** From the middle of each note to where the next may begin */
  private readonly room: Float64Array
  private widest = 1
  /** The note the user holds: it stays where it is put */
  held: number | null = null
  /** 0 for a note that is not there yet: it moves nothing */
  readonly present: Uint8Array
  private heat = 1

  constructor(readonly count: number, private readonly links: ReadonlyArray<readonly [number, number]>, private forces: Forces, known: (i: number) => Point | undefined = () => undefined) {
    this.x = new Float64Array(count)
    this.y = new Float64Array(count)
    this.vx = new Float64Array(count)
    this.vy = new Float64Array(count)
    this.degree = new Uint32Array(count)
    this.room = new Float64Array(count)
    this.present = new Uint8Array(count).fill(1)
    for (const [a, b] of links) {
      this.degree[a]!++
      this.degree[b]!++
    }
    for (let i = 0; i < count; i++) {
      const { x, y } = known(i) ?? sunflower(i)
      this.x[i] = x
      this.y[i] = y
      this.room[i] = dotSize(this.degree[i]!) + MARGIN
      this.widest = Math.max(this.widest, 2 * this.room[i]!)
    }
  }

  get isMoving() { return this.heat > COLD }

  place(note: number, x: number, y: number) {
    this.x[note] = x
    this.y[note] = y
  }

  warm(heat = 0.3) {
    this.heat = Math.max(this.heat, heat)
  }

  setForces(forces: Forces) {
    this.forces = forces
    this.warm()
  }

  /** Move until it rests, or the time is up. */
  settle(milliseconds: number) {
    const end = performance.now() + milliseconds
    while (this.isMoving && performance.now() < end) this.tick()
  }

  tick() {
    const { x, y, vx, vy, count, heat, present } = this
    const { link } = this.forces
    const length = this.forces.distance * DISTANCE
    const gravity = this.forces.center ** 2 * CENTER
    for (let i = 0; i < count; i++) {
      if (!present[i]) continue
      vx[i]! -= x[i]! * gravity * heat
      vy[i]! -= y[i]! * gravity * heat
    }
    for (const [a, b] of this.links) {
      if (!present[a] || !present[b]) continue
      const dx = x[b]! + vx[b]! - x[a]! - vx[a]! || 1e-3
      const dy = y[b]! + vy[b]! - y[a]! - vy[a]! || 1e-3
      const distance = Math.hypot(dx, dy)
      const pull = (distance - length) / distance * link * heat / Math.min(this.degree[a]!, this.degree[b]!)
      // The one with more links moves less
      const share = this.degree[a]! / (this.degree[a]! + this.degree[b]!)
      vx[b]! -= dx * pull * share
      vy[b]! -= dy * pull * share
      vx[a]! += dx * pull * (1 - share)
      vy[a]! += dy * pull * (1 - share)
    }
    this.repel()
    this.part()
    for (let i = 0; i < count; i++) {
      if (!present[i]) continue
      vx[i]! *= FRICTION
      vy[i]! *= FRICTION
      if (i === this.held) vx[i] = vy[i] = 0
      x[i]! += vx[i]!
      y[i]! += vy[i]!
    }
    this.heat *= COOLING
  }

  /** Two notes closer than their room move apart, also when all else has cooled down. */
  private part() {
    const { x, y, vx, vy, count, present, room, widest } = this
    // Only notes in the same square or one beside it can be that close: the last one of each square, and the one before each note
    const last = new Map<number, number>()
    const before = new Int32Array(count)
    for (let i = 0; i < count; i++) {
      if (!present[i]) continue
      const column = Math.floor((x[i]! + vx[i]!) / widest)
      const row = Math.floor((y[i]! + vy[i]!) / widest)
      for (let square = 0; square < 9; square++) {
        const key = (column + square % 3 - 1) * 0x100000 + row + Math.floor(square / 3) - 1
        for (let other = last.get(key) ?? -1; other >= 0; other = before[other]!) {
          const dx = x[i]! + vx[i]! - x[other]! - vx[other]! || 1e-3
          const dy = y[i]! + vy[i]! - y[other]! - vy[other]! || 1e-3
          const distance = Math.hypot(dx, dy)
          const wanted = room[i]! + room[other]!
          if (distance >= wanted) continue
          const push = (wanted - distance) / distance * STIFFNESS / 2
          vx[i]! += dx * push
          vy[i]! += dy * push
          vx[other]! -= dx * push
          vy[other]! -= dy * push
        }
      }
      const key = column * 0x100000 + row
      before[i] = last.get(key) ?? -1
      last.set(key, i)
    }
  }

  /** Barnes-Hut: the plane is cut in four again and again, and what is far away is taken together. */
  private repel() {
    const { x, y, vx, vy, count, heat, present } = this
    const repulsion = this.forces.repel ** 2 * REPEL * Math.min(MAX_PUSH, Math.max(1, FEW / count))
    let low = Infinity
    let high = -Infinity
    for (let i = 0; i < count; i++) {
      if (!present[i]) continue
      low = Math.min(low, x[i]!, y[i]!)
      high = Math.max(high, x[i]!, y[i]!)
    }
    // Four children a cell: 0 for none, a cell as its number, a note as -1 - its number
    const children = [0, 0, 0, 0]
    const mass = [0]
    const sumX = [0]
    const sumY = [0]
    const size = Math.max(high - low, 1)

    for (let i = 0; i < count; i++) {
      if (!present[i]) continue
      let cell = 0
      let left = low
      let top = low
      let half = size / 2
      for (let depth = 0; ; depth++) {
        mass[cell]!++
        sumX[cell]! += x[i]!
        sumY[cell]! += y[i]!
        // As good as one place: they count together
        if (depth === MAX_DEPTH) break
        const right = x[i]! >= left + half ? 1 : 0
        const below = y[i]! >= top + half ? 1 : 0
        const slot = cell * 4 + below * 2 + right
        const there = children[slot]!
        if (there === 0) {
          children[slot] = -1 - i
          break
        }
        left += right * half
        top += below * half
        half /= 2
        if (there > 0) {
          cell = there
          continue
        }
        // Taken by another note: both go into a cell of their own
        const other = -1 - there
        const made = mass.length
        children[slot] = made
        children.push(0, 0, 0, 0)
        mass.push(1)
        sumX.push(x[other]!)
        sumY.push(y[other]!)
        if (depth + 1 < MAX_DEPTH) children[made * 4 + (y[other]! >= top + half ? 2 : 0) + (x[other]! >= left + half ? 1 : 0)] = there
        cell = made
      }
    }

    const cells: number[] = []
    const sizes: number[] = []
    for (let i = 0; i < count; i++) {
      if (!present[i]) continue
      const push = (toX: number, toY: number, notes: number) => {
        // Never quite in one place, for there to be a way apart
        const dx = x[i]! - toX || (i % 2 ? 1e-3 : -1e-3)
        const dy = y[i]! - toY || (i % 3 ? 1e-3 : -1e-3)
        const force = repulsion * heat * notes / (dx * dx + dy * dy + SOFT * SOFT)
        vx[i]! += dx * force
        vy[i]! += dy * force
      }
      cells.push(0)
      sizes.push(size)
      while (cells.length > 0) {
        const cell = cells.pop()!
        const width = sizes.pop()!
        const middleX = sumX[cell]! / mass[cell]!
        const middleY = sumY[cell]! / mass[cell]!
        const dx = x[i]! - middleX
        const dy = y[i]! - middleY
        const isLast = !children[cell * 4] && !children[cell * 4 + 1] && !children[cell * 4 + 2] && !children[cell * 4 + 3]
        if (isLast || width * width < FAR * FAR * (dx * dx + dy * dy)) {
          push(middleX, middleY, mass[cell]!)
          continue
        }
        for (let slot = cell * 4; slot < cell * 4 + 4; slot++) {
          const child = children[slot]!
          if (child > 0) {
            cells.push(child)
            sizes.push(width / 2)
          } else if (child < 0 && child !== -1 - i) push(x[-1 - child]!, y[-1 - child]!, 1)
        }
      }
    }
  }
}
