/** Files of the workspace shown as pages in the built-in browser. Browser-safe: no Node imports. */

export type PageProblem = 'missing' | 'outside' | 'secret' | 'no-index'

export interface OpenInBrowserOperations {
  /**
   * Whether a file may be shown, and from where. `path`: absolute, or starting with `~`; a folder stands for its `index.html`.
   * `root`: the folder everything on the page comes from. `file`: from the root, `/` between folders.
   */
  pageOpen: {
    request: { path: string }
    result: { page: { root: string; file: string } } | { problem: PageProblem; folders: string[] }
  }
  /**
   * A part of a file of a page. `folder`: that of the page, from the root: a build expects `/assets/a.js` there.
   * The answer's `file` is where it was found.
   */
  pageRead: {
    request: { root: string; file: string; folder: string; offset: number; length: number }
    result: { file: string; size: number; version: string; bytes: Uint8Array } | { isFolder: true } | { problem: PageProblem }
  }
}

export type OpenInBrowserRequest = { [Op in keyof OpenInBrowserOperations]: { op: Op } & OpenInBrowserOperations[Op]['request'] }[keyof OpenInBrowserOperations]
export type OpenInBrowserResult = OpenInBrowserOperations[keyof OpenInBrowserOperations]['result']

/** The largest part one `pageRead` gives; a message to a server may have 16 MB, and bytes grow by a third in it. */
export const MAX_PART = 4 * 1024 * 1024

const SHOWN: Record<string, string> = {
  html: 'text/html', htm: 'text/html', xhtml: 'application/xhtml+xml', svg: 'image/svg+xml', pdf: 'application/pdf',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  bmp: 'image/bmp', ico: 'image/x-icon',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/mp4', ogv: 'video/ogg',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
  json: 'application/json', xml: 'text/xml', txt: 'text/plain', log: 'text/plain',
  // As text/csv it would be downloaded
  csv: 'text/plain', tsv: 'text/plain',
}

/** Those a page needs, and text an agent may want to see as it is */
const OTHERS: Record<string, string> = {
  css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', cjs: 'text/javascript', map: 'application/json',
  webmanifest: 'application/manifest+json', wasm: 'application/wasm', vtt: 'text/vtt',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  md: 'text/plain', yaml: 'text/plain', yml: 'text/plain',
}

const extensionOf = (path: string) => /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? ''

export const isWebPage = (path: string) => /\.html?$/i.test(path)

/** Worth offering to open in the browser. */
export const showsInBrowser = (path: string) => Object.hasOwn(SHOWN, extensionOf(path))

/** Null for a file the browser would download instead. */
export function contentType(path: string): string | null {
  const extension = extensionOf(path)
  const type = Object.hasOwn(SHOWN, extension) ? SHOWN[extension]! : Object.hasOwn(OTHERS, extension) ? OTHERS[extension]! : null
  return type && /^text\/|json|javascript|xhtml/.test(type) ? `${type}; charset=utf-8` : type
}
