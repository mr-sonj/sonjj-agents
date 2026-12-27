/** Code in a note: blocks between lines of ``` or ~~~, and in a line. */

/**
 * All code, for a pattern that is to pass over it. Two groups, `fence` and `ticks`, which come first.
 * "```a``` b" at the start of a line is code in that line, not the start of a block.
 */
export const CODE = String.raw`(?:^|\n) {0,3}(?<fence>\x60{3,}(?!\x60)(?![^\n]*\x60)|~{3,})[^\n]*(?:\n[\s\S]*?(?:\n {0,3}\k<fence>[\x60~]*[ \t]*(?=\n|$)|$)|$)|(?<!\x60)(?<ticks>\x60+)(?!\x60)[\s\S]*?[^\x60]\k<ticks>(?!\x60)`

/** An HTML tag, in which a `#` is a color and a `==` part of an address. */
export const HTML_TAG = String.raw`<\/?[a-zA-Z][^<>\n]*>`

/** Asked for each line in turn: whether it belongs to a block of code, the lines around it included. */
export function codeReader(): (line: string) => boolean {
  let open = ''
  return line => {
    if (open) {
      const mark = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line)?.[1]
      if (mark?.startsWith(open)) open = ''
      return true
    }
    // "```a``` b" is code in a line
    open = /^ {0,3}(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(line.trimEnd())?.slice(1).find(Boolean) ?? ''
    return open !== ''
  }
}
