import type { Session as ElectronSession } from 'electron'
import { siteOrigin } from './address'

type Headers = Record<string, string[]>

const KEPT = 1000

/**
 * Other servers are not told the address of a page that asks them for something: with it, a page of theirs could read
 * the files beside it (see `siteId`). They hear `null`, as from a file opened by a browser.
 */
export class HiddenOrigins {
  private readonly hidden = new Map<number, string>()

  watch({ webRequest }: Pick<ElectronSession, 'webRequest'>): void {
    webRequest.onBeforeSendHeaders((details, callback) => {
      const requestHeaders = this.hide(details.id, details.requestHeaders)
      callback(requestHeaders ? { requestHeaders } : {})
    })
    webRequest.onHeadersReceived((details, callback) => {
      const responseHeaders = this.putBack(details.id, details.responseHeaders)
      callback(responseHeaders ? { responseHeaders } : {})
    })
  }

  /** Null when nothing is to be changed. */
  hide(request: number, headers: Record<string, string>): Record<string, string> | null {
    const name = Object.keys(headers).find(key => key.toLowerCase() === 'origin')
    const origin = name && siteOrigin(headers[name]!)
    if (!origin) return null
    this.hidden.set(request, origin)
    // Those that never got an answer
    if (this.hidden.size > KEPT) this.hidden.delete(this.hidden.keys().next().value!)
    return { ...headers, [name]: 'null' }
  }

  /** A server that allows the origin it heard means this one. */
  putBack(request: number, headers: Headers | undefined): Headers | null {
    const origin = this.hidden.get(request)
    this.hidden.delete(request)
    const name = headers && Object.keys(headers).find(key => key.toLowerCase() === 'access-control-allow-origin')
    if (!origin || !name || headers[name]?.[0] !== 'null') return null
    return { ...headers, [name]: [origin] }
  }
}
