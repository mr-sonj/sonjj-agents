/** Which names of the graph are shown, and how large: none over another. */

const SQUARE = 16

const between = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value))

/** The radius of a dot at zoom 1, by its links. */
export const dotSize = (links: number) => Math.min(2 + 0.6 * Math.sqrt(links), 8)

/** How far a name has come up, 0 to 1. Notes with more links have theirs earlier; a higher threshold asks for more zoom. */
export const nameFade = (zoom: number, threshold: number, links = 0) =>
  between(0, 2 * (Math.log2(zoom) + 0.7 * Math.log2(dotSize(links) / dotSize(0)) + 0.25 - threshold), 1)

/** Names are for reading: they hardly grow with the dots. */
export const nameSize = (zoom: number) => between(10, 11 + Math.log2(zoom) * 0.6, 12.5)

/** The room on screen that names have taken. */
export class NameRoom {
  private readonly taken = new Set<number>()

  /** Whether the name still fits there; if so, the place is its own. */
  take(left: number, top: number, width: number, height: number): boolean {
    const squares: number[] = []
    for (let column = Math.floor(left / SQUARE); column * SQUARE < left + width; column++) {
      for (let row = Math.floor(top / SQUARE); row * SQUARE < top + height; row++) {
        const square = column * 0x10000 + row
        if (this.taken.has(square)) return false
        squares.push(square)
      }
    }
    for (const square of squares) this.taken.add(square)
    return true
  }
}
