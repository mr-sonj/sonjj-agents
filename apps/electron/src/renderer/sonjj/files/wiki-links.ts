/** `[[file]]`, `[[folder/file#heading|shown text]]` */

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
const CODE_OR_LINK = /(^|\n)( {0,3})(`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?(?:\n {0,3}\3[`~]*[ \t]*(?=\n|$)|$)|$)|(`+)(?!`)[\s\S]*?[^`]\4(?!`)|!?\[\[([^[\]\n]+)\]\]/g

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

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const EMBED = /^\s*(?:!\[\[([^[\]\n]+)\]\]|!\[[^\]\n]*\]\((?:<([^>\n]+)>|([^)\s]+))[^)\n]*\))\s*$/

/** The pictures that stand on a line of their own, outside code, as links to follow. */
export function pictureLines(markdown: string): Map<number, string> {
  const found = new Map<number, string>()
  let fence = ''
  markdown.split('\n').forEach((line, i) => {
    const mark = FENCE.exec(line)?.[1]
    if (fence) {
      if (mark?.startsWith(fence)) fence = ''
      return
    }
    if (mark) {
      fence = mark
      return
    }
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
  return markdown.replace(CODE_OR_LINK, (whole, _line, _indent, _fence, _ticks, inner: string | undefined) => {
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
