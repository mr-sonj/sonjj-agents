/** `#tags` in a note. A number alone is none: `#12` is an issue, or a place in a list. */

import { CODE, HTML_TAG } from './fences'
import { ADDRESS } from './wiki-links'

const TAG = String.raw`#(?!\d+(?![\p{L}\p{M}\p{N}_/-]))([\p{L}\p{M}\p{N}_/-]+)`
/** In its name a `#` starts a heading */
const WIKI_LINK = String.raw`!?\[\[[^[\]\n]+\]\]`
const SCHEME = 'tag:'

export function findTags(line: string): Array<{ tag: string; from: number; to: number }> {
  return [...line.matchAll(new RegExp(String.raw`${WIKI_LINK}|(?<![^\s])${TAG}`, 'gu'))]
    .flatMap(({ 0: whole, 1: tag, index }) => tag === undefined ? [] : [{ tag, from: index, to: index + whole.length }])
}

export const tagUrl = (tag: string) => SCHEME + encodeURIComponent(tag.replace(/^#/, ''))

export const tagOf = (url: string): string | null => url.startsWith(SCHEME) ? decodeURIComponent(url.slice(SCHEME.length)) : null

/** With the tags as links, which `tagOf` reads back. Code, HTML and links, in which there are none, come first. */
const CODE_OR_TAG = new RegExp(String.raw`${CODE}|${HTML_TAG}|${WIKI_LINK}|!?\[[^\]\n]*\]${ADDRESS}|(?<![^\s])${TAG}`, 'gu')

export const tagsToMarkdown = (markdown: string) => markdown.replace(CODE_OR_TAG, (whole, _fence, _ticks, _bracketed, _bare, tag: string | undefined) =>
  tag === undefined ? whole : `[#${tag.replace(/_/g, '\\_')}](${tagUrl(tag)})`)
