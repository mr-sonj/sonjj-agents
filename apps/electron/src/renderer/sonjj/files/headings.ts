/** Finding the place in a note that a link names after its `#`. */

/** The same for "My Part!", `my-part` and "**My** part". */
export const headingKey = (text: string) => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** The line of a heading, or of a block marked `^id`, counted from 0; -1 when it is not there. */
export function findHeading(text: string, heading: string): number {
  const lines = text.split(/\r?\n/)
  if (heading.startsWith('^')) return lines.findIndex(line => line.trimEnd().endsWith(heading) && /(^|\s)$/.test(line.trimEnd().slice(0, -heading.length)))
  const wanted = headingKey(heading)
  if (!wanted) return -1
  let fence = ''
  return lines.findIndex(line => {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark && (!fence || mark.startsWith(fence))) fence = fence ? '' : mark
    if (fence) return false
    const title = /^ {0,3}#{1,6}\s+(.*)$/.exec(line)?.[1]
    // A link in a heading is known by the text it shows
    return title !== undefined && headingKey(title.replace(/\[\[(?:[^[\]|]*\|)?([^[\]]*)\]\]|\[([^\]]*)\]\([^)]*\)/g, '$1$2')) === wanted
  })
}
