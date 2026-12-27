/** `==highlights==` and `$formulas$`, which the app's Markdown does not know. */

import { CODE, HTML_TAG } from './fences'

const MATH = String.raw`(?<![\\$])\$(?=[^\s$])([^$\n\x60]*?[^\s$\\\x60])\$(?![\d$])`
const HIGHLIGHT = String.raw`(?<!=)==(?=[^\s=])([^\n]*?[^\s=])==(?!=)`

export interface NoteMark { kind: 'math' | 'highlight'; from: number; to: number; inner: string }

/** Those in one line, code or not. A price is no formula: `$5 and $6`, `$2M–$4M`. */
export function findMarks(line: string): NoteMark[] {
  return [...line.matchAll(new RegExp(`${MATH}|${HIGHLIGHT}`, 'g'))].map(match => ({
    kind: match[1] === undefined ? 'highlight' : 'math', from: match.index, to: match.index + match[0].length, inner: match[1] ?? match[2]!,
  }))
}

/** What is left as it is: code, HTML tags, formulas on lines of their own, where links lead */
const KEPT = String.raw`${CODE}|${HTML_TAG}|\$\$[\s\S]*?\$\$|\]\([^)\n]*\)|https?:\/\/\S+`
const ALL = new RegExp(`${KEPT}|${MATH}|${HIGHLIGHT}`, 'g')

/** In the way the app's Markdown writes them. */
export const marksToMarkdown = (markdown: string): string =>
  markdown.replace(ALL, (whole, _fence, _ticks, math: string | undefined, highlight: string | undefined) =>
    math !== undefined ? `$$${math}$$` : highlight !== undefined ? `<mark>${marksToMarkdown(highlight)}</mark>` : whole)
