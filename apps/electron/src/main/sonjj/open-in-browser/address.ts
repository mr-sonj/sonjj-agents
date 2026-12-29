/** Addresses of workspace files in the built-in browser: `sonjj-file://<id>/folder/page.html`. */

import { createHmac } from 'node:crypto'

export const SCHEME = 'sonjj-file'

/** Told to Electron before the app is ready, together with the other schemes: it takes only one list. */
export const PAGE_SCHEME = {
  scheme: SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
}

export interface PageSite {
  workspaceId: string
  /** The folder every file of the page comes from, on the computer the workspace is on */
  root: string
  /** That of the page, from the root, `/` between folders */
  folder: string
}

/**
 * The host of a page's address. Other web pages must not be able to guess it, as a worker of theirs is not stopped by
 * `isFromSamePage`. The same every time, for what a page keeps in the browser to be there again.
 */
export const siteId = (secret: Uint8Array, { workspaceId, root, folder }: PageSite) =>
  createHmac('sha256', secret).update(JSON.stringify([workspaceId, root, folder])).digest('hex').slice(0, 40)

export const pageAddress = (id: string, file: string, suffix = '') =>
  `${SCHEME}://${id}/${file.split('/').map(encodeURIComponent).join('/')}${suffix}`

export const isPageAddress = (url: string) => url.startsWith(`${SCHEME}://`)

const siteOf = (url: string) => new RegExp(`^${SCHEME}://([0-9a-f]+)(?=[/?#]|$)`).exec(url)?.[1] ?? null

/** That of a page of the workspace, as the browser has it; null for others. `URL.origin` is 'null' for all of them. */
export const siteOrigin = (url: string) => {
  const id = siteOf(url)
  return id && `${SCHEME}://${id}`
}

export const isSameSite = (url: string, other: string) => siteOf(url) !== null && siteOf(url) === siteOf(other)

interface AskingFrame { origin?: string; parent?: AskingFrame | null }

/**
 * Whether a request for a workspace file comes from a page of the same site, or opens a page of its own. The browser
 * does not apply its rules on other origins to answers made by the app, so any web page could read them.
 */
export function isFromSamePage(details: { url: string; resourceType?: string; frame?: AskingFrame | null }): boolean {
  if (!isPageAddress(details.url) || details.resourceType === 'mainFrame') return true
  try {
    if (isSameSite(details.url, details.frame?.origin ?? '')) return true
    // A frame still has the origin of what it showed before; the page it is in shows it a file now
    return details.resourceType === 'subFrame' && isSameSite(details.url, details.frame?.parent?.origin ?? '')
  } catch {
    // The frame is gone
    return false
  }
}

export interface FilePath {
  path: string
  /** `?query#part` */
  suffix: string
  /** Written as `file://` */
  isFileUrl: boolean
}

/** The file someone means with what they typed as an address; null when that is no path. */
export function filePathOf(typed: string): FilePath | null {
  if (/^file:\/\//i.test(typed)) {
    try {
      const url = new URL(typed)
      // The path is of the computer the workspace is on, which may run another system than this one
      const path = decodeURIComponent(url.pathname).replace(/^\/(?=[a-z]:)/i, '')
      return { path, suffix: url.search + url.hash, isFileUrl: true }
    } catch {
      return null
    }
  }
  return /^(\/(?!\/)|\\\\|~[\\/]|[a-z]:[\\/])/i.test(typed) ? { path: typed, suffix: '', isFileUrl: false } : null
}

/** `page.html?a=1#b` when there is no file of that name. */
export function splitSuffix(path: string): { path: string; suffix: string } | null {
  const found = /^(.*?\.html?)([?#].*)$/i.exec(path)
  return found && { path: found[1]!, suffix: found[2]! }
}

/** What a `Range` header asks for. `invalid`: past the end. Null without one, or for one that may be ignored. */
export function rangeOf(header: string | null, size: number): { start: number; end: number } | 'invalid' | null {
  const found = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '')
  if (!found || (!found[1] && !found[2])) return null
  const last = size - 1
  if (!found[1]) return size === 0 || Number(found[2]) === 0 ? 'invalid' : { start: Math.max(0, size - Number(found[2])), end: last }
  const start = Number(found[1])
  const end = found[2] ? Math.min(Number(found[2]), last) : last
  if (found[2] && Number(found[2]) < start) return null
  return start > last ? 'invalid' : { start, end }
}
