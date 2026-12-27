/** `[[file]]`, `[[folder/file#heading|shown text]]` */

import { CODE, codeReader } from './fences'

export interface WikiLink {
  /** Empty for a place in the same note */
  target: string
  /** After the `#`; empty when there is none */
  heading: string
  label: string
}

const SCHEME = 'wikilink:'
const LINK = /!?\[\[([^[\]\n]+)\]\]/g
/** Code first, so a link in it is taken as code */
const CODE_OR_LINK = new RegExp(String.raw`${CODE}|!?\[\[([^[\]\n]+)\]\]`, 'g')

/** What follows the `[text]` of an ordinary link. Two groups: the address between `< >`, or without. It may have pairs of parentheses in it. */
export const ADDRESS = String.raw`\((?:<([^>\n]+)>|((?:[^()\s]|\([^()\s]*\))+)(?=[\s)]))[^)\n]*\)`

export function parseWikiLink(inner: string): WikiLink {
  // In a table the bar is written \|
  const [link = '', shown] = inner.split(/\\?\|/, 2)
  const [file = '', ...headings] = link.split('#')
  const target = file.trim()
  // `#Chapter#Part` leads to the part
  return { target, heading: headings.at(-1)?.trim() ?? '', label: (shown ?? link).trim() || target }
}

/** The link as a URL, which `wikiLinkTarget` reads back. */
export const wikiLinkUrl = ({ target, heading }: Pick<WikiLink, 'target' | 'heading'>) =>
  SCHEME + [target, heading].filter((part, i) => i === 0 || part).map(part => encodeURIComponent(part).replace(/[()]/g, char => char === '(' ? '%28' : '%29')).join('#')

export const isImage = (path: string) => /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i.test(path)

const EMBED = new RegExp(String.raw`^\s*(?:!\[\[([^[\]\n]+)\]\]|!\[[^\]\n]*\]${ADDRESS})\s*$`)

/** The pictures that stand on a line of their own, outside code, as links to follow. */
export function pictureLines(markdown: string): Map<number, string> {
  const found = new Map<number, string>()
  const isCode = codeReader()
  markdown.split('\n').forEach((line, i) => {
    if (isCode(line)) return
    const embed = EMBED.exec(line)
    if (!embed) return
    const wiki = embed[1] === undefined ? null : parseWikiLink(embed[1])
    const url = wiki ? wikiLinkUrl(wiki) : (embed[2] ?? embed[3])!
    const file = wiki?.target ?? relativeLinkTarget(url)
    if (file && isImage(file)) found.set(i, url)
  })
  return found
}

/** Where the links in a text are, code or not. */
export function findWikiLinks(text: string): Array<WikiLink & { from: number; to: number }> {
  return [...text.matchAll(LINK)].map(match => ({ from: match.index, to: match.index + match[0].length, ...parseWikiLink(match[1]!) }))
}

/** Markdown with its wiki links as ordinary links, which `wikiLinkTarget` reads back. */
export function wikiLinksToMarkdown(markdown: string): string {
  return markdown.replace(CODE_OR_LINK, (whole, _fence, _ticks, inner: string | undefined) => {
    if (inner === undefined) return whole
    const link = parseWikiLink(inner)
    if (!link.target && !link.heading) return link.label
    return `[${link.label.replace(/^#/, '').replace(/[\\*_`~<>|]/g, '\\$&')}](${wikiLinkUrl(link)})`
  })
}

export function wikiLinkTarget(url: string): Pick<WikiLink, 'target' | 'heading'> | null {
  if (!url.startsWith(SCHEME)) return null
  const [target = '', heading = ''] = url.slice(SCHEME.length).split('#').map(decodeURIComponent)
  return { target, heading }
}

/** What an ordinary link says after its `#`. */
export function headingOf(url: string): string {
  const heading = url.split('#')[1] ?? ''
  try {
    return decodeURIComponent(heading)
  } catch {
    return heading
  }
}

/** The path in an ordinary link to a file, for the server to find; null for web links and anchors. */
export function relativeLinkTarget(url: string): string | null {
  const file = url.replace(/^file:\/\/(?=\/)/i, '').replace(/^\/(?=[a-z]:[\\/])/i, '')
  if (!/^[a-z]:[\\/]/i.test(file) && /^([a-z][a-z\d+.-]*:|\/\/|#)/i.test(file)) return null
  const path = file.split(/[?#]/)[0]!.replace(/^\.\//, '')
  try {
    return decodeURIComponent(path) || null
  } catch {
    return path || null
  }
}

/** The link at a place in a line, as `followLink` takes it. */
export function linkAt(line: string, column: number): string | null {
  const wiki = findWikiLinks(line).find(link => column >= link.from && column <= link.to)
  if (wiki) return wiki.target || wiki.heading ? wikiLinkUrl(wiki) : null
  for (const match of line.matchAll(new RegExp(String.raw`\[[^\]\n]*\]${ADDRESS}|(https?:\/\/[^\s<>)\]]+)`, 'g'))) {
    if (column >= match.index && column <= match.index + match[0].length) return match[1] ?? match[2] ?? match[3]!
  }
  return null
}

export interface LinkedTo { target: string; heading: string; byPath: boolean; from: number; to: number }

/** The link to a file at a place in a line. */
export function linkedAt(line: string, column: number): LinkedTo | null {
  const isAt = ({ from, to }: { from: number; to: number }) => column >= from && column <= to
  const wiki = findWikiLinks(line).find(isAt)
  if (wiki) return isImage(wiki.target) ? null : { target: wiki.target, heading: wiki.heading, byPath: false, from: wiki.from, to: wiki.to }
  for (const match of line.matchAll(new RegExp(String.raw`(?<!!)\[[^\]\n]*\]${ADDRESS}`, 'g'))) {
    const place = { from: match.index, to: match.index + match[0].length }
    if (!isAt(place)) continue
    const url = (match[1] ?? match[2])!
    const target = relativeLinkTarget(url)
    return target && !isImage(target) ? { target, heading: headingOf(url), byPath: true, ...place } : null
  }
  return null
}
