/** Recognizing files and folders in what an agent writes. */

import { FILE_EXTENSIONS_PATTERN } from '../../lib/file-classification'

export interface FileTarget {
  path: string
  /** From 1 */
  line?: number
}

/**
 * Letters of a name in plain text: `\w` knows only the English ones. Not those of languages written without
 * spaces, such as Chinese, where the words before a path would become part of it.
 */
export const WORD = `${['Latin', 'Greek', 'Cyrillic', 'Armenian', 'Georgian', 'Hebrew', 'Arabic', 'Devanagari', 'Hangul'].map(script => `\\p{Script=${script}}`).join('')}\\p{M}\\p{N}_`

/** What comes after a path to say where in the file */
export const LINE_IN_TEXT = '(?::\\d+(?:-\\d+|:\\d+)?|#L\\d+(?:C\\d+)?(?:-L?\\d+(?:C\\d+)?)?)'

/** Folders at the top of a disk, for `/api/users` not to count as one */
const TOP = '(?:Users|home|Volumes|root|private|tmp|var|opt|etc|usr|mnt|srv|media|Applications|Library)'

/** `console.log`, `response.json`: a name that is code far more often than a file */
const CODE_NAME = /^(?:console|logger|math|np|numpy|torch|res|resp|response|req|request|body|self|this|window|document|history|router)\.[a-z]+$|^[^\\/]+\.env$/i

/** A name alone that looks like a web site to `linkify-it`. `bun.sh` and `docs.rs` are one */
export const isFileName = (name: string) => /^[^\\/@]+\.(?:(?:md|py)|[a-z]{2,}:\d+(?:[-:]\d+)?)$/i.test(name) && HAS_EXTENSION.test(splitLine(name).path)

export const isCodeName = (name: string) => CODE_NAME.test(name)

const LINE = /(?::(\d+)(?:-\d+|:\d+)?|#L(\d+)(?:C\d+)?(?:-L?\d+(?:C\d+)?)?)$/
const HAS_EXTENSION = new RegExp(`[^\\\\/]\\.(?:${FILE_EXTENSIONS_PATTERN})$`, 'iu')
const ABSOLUTE = /^(?:\/|~[\\/]|[a-z]:[\\/])/i
const ABSOLUTE_FOLDER = new RegExp(`^(?:~[\\\\/].|[a-z]:[\\\\/].|/${TOP}(?:/|$))`, 'iu')
const SCHEME = /^(?:[a-z][a-z\d+.-]+:|\/\/|#)/i

function splitLine(text: string): FileTarget {
  const match = LINE.exec(text)
  const line = Number(match?.[1] ?? match?.[2])
  return match && line > 0 ? { path: text.slice(0, match.index), line } : { path: text }
}

/** The address of a link; null when it is no path for certain. */
export function linkedFile(address: string): FileTarget | null {
  const target = splitLine(address)
  const { path } = target
  if (!path || SCHEME.test(path) || /[\n<>|"*?]/.test(path)) return null
  if (HAS_EXTENSION.test(path) || ABSOLUTE_FOLDER.test(path)) return target
  return /^\.\.?\/./.test(path) || /^[^/\s~].*\/$/.test(path) ? target : null
}

/** A path on its own between backticks. Commands, routes and expressions are there too, so it is stricter than for a link. */
export function writtenFile(code: string): FileTarget | null {
  if (code.length > 500 || code !== code.trim() || /[$`{}=;,]|\.\.\./.test(code)) return null
  const target = linkedFile(code)
  if (!target) return null
  const { path } = target
  if (isCodeName(path)) return null
  if (!/\s/.test(path)) return target
  // With spaces it may be a command: `cat src/a.ts`, `/bin/ls -l /tmp/a.txt`
  if (/\s[-~./\\]/.test(path) || !/[\\/]/.test(path)) return null
  return ABSOLUTE.test(path) || !/^(?:\.|[a-z][a-z\d_-]*\s)/.test(path) ? target : null
}

const FOLDER_IN_TEXT = new RegExp(`(?<=^|[\\s(\\[{<])(?:~|/${TOP})/[${WORD}\\-./@%]+`, 'gu')

/** The next word goes on with the path: "/Users/you/My" and "notes/a.md" */
const NEXT_WORD = new RegExp(`^ [${WORD}\\-.]+/[${WORD}\\-./@%]*`, 'u')
/** A path may go on after more words, or the words are just text: nobody can tell */
const LATER_WORD = new RegExp(`^(?: [${WORD}\\-]+){2,4}/`, 'u')

interface FoundFolder {
  path: string
  start: number
  end: number
  /** Only the start of a path with a space in it, up to `end`: neither this nor what is in there is a link */
  isCut: boolean
}

/** Folders by their whole path in plain text. */
export function findFolders(text: string): FoundFolder[] {
  return [...text.matchAll(FOLDER_IN_TEXT)].flatMap(({ 0: found, index }): FoundFolder[] => {
    const path = found.replace(/\.+$/, '')
    const end = index + path.length
    // "/Users/you/notes. See src/a.ts" and "/Users/you/a.md src/b.md" are two things
    const after = path === found && !HAS_EXTENSION.test(path) ? text.slice(end, end + 300) : ''
    const more = NEXT_WORD.exec(after)?.[0]
    if (more) return [{ path, start: index, end: end + more.length, isCut: true }]
    return LATER_WORD.test(after) ? [] : [{ path, start: index, end, isCut: false }]
  })
}

/** The parts of a text that are code: blocks, also one still being written, and code in a line. */
export function codeRanges(text: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = []
  /** Code in a line, in the text between two blocks */
  const addInline = (start: number, end: number) => {
    for (const { 0: code, index } of text.slice(start, end).matchAll(/(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?[^`]\1(?!`)/g)) {
      ranges.push({ start: start + index, end: start + index + code.length })
    }
  }
  let open: { mark: string; start: number } | null = null
  let prose = 0
  for (let start = 0; start < text.length;) {
    const newline = text.indexOf('\n', start)
    const end = newline < 0 ? text.length : newline + 1
    const line = text.slice(start, end).trimEnd()
    if (open) {
      const mark = /^[ \t>]*(`{3,}|~{3,})$/.exec(line)?.[1]
      if (mark?.startsWith(open.mark)) {
        ranges.push({ start: open.start, end })
        open = null
        prose = end
      }
    } else {
      // In a list or a quote too. "```a``` b" is code in a line
      const mark = /^(?:[ \t>]|[-*+][ \t]|\d+[.)][ \t])*(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(line)?.slice(1).find(Boolean)
      if (mark) {
        addInline(prose, start)
        open = { mark, start }
      }
    }
    start = end
  }
  if (open) ranges.push({ start: open.start, end: text.length })
  else addInline(prose, text.length)
  return ranges
}
