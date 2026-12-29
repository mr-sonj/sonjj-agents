import { posix } from 'node:path'
import type { BrowserWindow, Session as ElectronSession } from 'electron'
import type { OpenInBrowserOperations, PageProblem } from '@craft-agent/shared/sonjj/open-in-browser/types'
import { contentType } from '@craft-agent/shared/sonjj/open-in-browser/types'
import { HiddenOrigins } from './hidden-origins'
import { filePathOf, isFromSamePage, pageAddress, rangeOf, SCHEME, siteId, splitSuffix, type PageSite } from './address'

/** Asks the computer the workspace is on. */
export type AskWorkspace = <Op extends keyof OpenInBrowserOperations>(
  workspaceId: string, op: Op, request: OpenInBrowserOperations[Op]['request'],
) => Promise<OpenInBrowserOperations[Op]['result']>

export interface PageWorkspaces {
  /** The workspace here for an id, which may be the one its server has for it; null when there is none */
  find(id: string): { id: string; isRemote: boolean } | null
  ask: AskWorkspace
}

type Part = Extract<OpenInBrowserOperations['pageRead']['result'], { bytes: Uint8Array }>

/** Small enough for a slow connection to bring one well before it counts as lost */
const PART = 512 * 1024

const HEADERS = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
}

/** Why a file is not shown, in words for the one who asked for it. */
export class CannotShow extends Error {}

/** Shows files of workspaces in the built-in browser, wherever they are. */
export class FilePages {
  private readonly sites = new Map<string, PageSite>()

  constructor(
    private readonly workspaces: PageWorkspaces,
    private readonly secret: () => Uint8Array,
    private readonly showProblem: (window: BrowserWindow, text: string) => void = () => {},
  ) {}

  /** For what the user typed in the address bar, which says nothing by itself. False when it is about something else. */
  tell(window: BrowserWindow, error: unknown): boolean {
    if (!(error instanceof CannotShow)) return false
    if (!window.isDestroyed()) this.showProblem(window, error.message)
    return true
  }

  /** The address to load for what was typed: that of the file when it is a path, else the same. Throws, in words for an agent, when the file cannot be shown. */
  async address(typed: string, workspaceId: string | null): Promise<string> {
    try {
      return await this.find(typed, workspaceId)
    } catch (error) {
      throw new CannotShow(error instanceof Error ? error.message : String(error))
    }
  }

  private async find(typed: string, workspaceId: string | null): Promise<string> {
    const wanted = filePathOf(typed)
    if (!wanted) return typed
    const workspace = workspaceId ? this.workspaces.find(workspaceId) : null
    if (!workspace) {
      if (wanted.isFileUrl) return typed
      throw new Error('This browser window belongs to no workspace, so it cannot open a file by its path.')
    }
    const canReadItself = wanted.isFileUrl && !workspace.isRemote
    let { path, suffix } = wanted
    let answer = await this.workspaces.ask(workspace.id, 'pageOpen', { path })
    const split = 'problem' in answer && !wanted.isFileUrl ? splitSuffix(path) : null
    if (split) {
      const again = await this.workspaces.ask(workspace.id, 'pageOpen', { path: split.path })
      if ('page' in again) [answer, path, suffix] = [again, split.path, split.suffix]
    }
    if ('problem' in answer) {
      // On this computer the browser can read any file by itself
      if ((answer.problem === 'outside' || answer.problem === 'no-index') && canReadItself) return typed
      throw new Error(explain(answer.problem, path, answer.folders, workspace.isRemote))
    }
    const { root, file } = answer.page
    if (!contentType(file) && canReadItself) return typed
    if (!contentType(file)) throw new Error(`The browser cannot show this kind of file: ${path}`)
    const site: PageSite = { workspaceId: workspace.id, root, folder: file.split('/').slice(0, -1).join('/') }
    const id = siteId(this.secret(), site)
    this.sites.set(id, site)
    return pageAddress(id, file, suffix)
  }

  /** Whether a request may go on; see `isFromSamePage`. */
  readonly mayLoad = isFromSamePage

  serve(session: ElectronSession): void {
    session.protocol.handle(SCHEME, request => this.respond(request))
    new HiddenOrigins().watch(session)
  }

  async respond(request: Request): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: HEADERS })
    const url = new URL(request.url)
    const site = this.sites.get(url.host)
    if (!site) return notice(410, 'This address is from before the app was restarted. Open the file again.')
    let file: string
    try {
      file = decodeURIComponent(url.pathname).replace(/^\/+|\/+$/g, '')
    } catch {
      return notice(400, 'Not a file name.')
    }
    const read = (file: string, offset: number, length: number) =>
      this.workspaces.ask(site.workspaceId, 'pageRead', { root: site.root, file, folder: site.folder, offset, length })
    try {
      // Where the range starts is known only with the size, except for the usual `bytes=123-`
      const { asked, length } = firstPart(request)
      let part = await read(file, asked, length)
      if ('isFolder' in part) {
        if (url.pathname.endsWith('/') || file === '') part = await read(posix.join(file, 'index.html'), asked, length)
        // Else the links of the page would start one folder too high
        else return new Response(null, { status: 302, headers: { ...HEADERS, Location: `${url.pathname}/${url.search}` } })
      }
      if ('isFolder' in part) return notice(404, 'Not found.')
      if ('problem' in part) return part.problem === 'missing' || part.problem === 'no-index' ? notice(404, 'Not found.') : notice(403, 'This file may not be shown.')
      return this.whole(request, part, asked, read)
    } catch (error) {
      return notice(502, error instanceof Error ? error.message : String(error))
    }
  }

  private whole(request: Request, first: Part, offset: number, read: (file: string, offset: number, length: number) => ReturnType<AskWorkspace>): Response {
    const known = contentType(first.file) ?? 'application/octet-stream'
    const type = offset === 0 && namesCharset(known, first.bytes) ? known.replace(/;.*/, '') : known
    const range = rangeOf(request.headers.get('range'), first.size)
    const headers: Record<string, string> = { ...HEADERS, 'Content-Type': type, 'Accept-Ranges': 'bytes' }
    if (range === 'invalid') return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${first.size}` } })
    const { start, end } = range ?? { start: 0, end: first.size - 1 }
    headers['Content-Length'] = String(end - start + 1)
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${first.size}`
    const status = range ? 206 : 200
    if (request.method === 'HEAD' || end < start) return new Response(null, { status, headers })

    let at = start
    let ready: Uint8Array | null = start === offset && first.bytes.length > 0 ? first.bytes : null
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        let bytes = ready
        ready = null
        if (!bytes) {
          const part = await read(first.file, at, Math.min(PART, end - at + 1))
          // Half of the old file and half of the new one is neither
          if (!('bytes' in part) || part.version !== first.version) throw new Error('The file changed while it was read')
          bytes = part.bytes
        }
        if (bytes.length === 0) throw new Error('The file ended early')
        bytes = bytes.subarray(0, end - at + 1)
        at += bytes.length
        controller.enqueue(bytes)
        if (at > end) controller.close()
      },
    }, { highWaterMark: 0 })
    return new Response(body, { status, headers })
  }
}

/** No more than is asked for: a video is opened by asking for its first 2 bytes. */
function firstPart(request: Request): { asked: number; length: number } {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range')?.trim() ?? '') ?? []
  const asked = Number(from || 0)
  // Only its size matters yet
  if (request.method === 'HEAD' || (!from && to)) return { asked, length: 0 }
  return { asked, length: to && Number(to) >= asked ? Math.min(PART, Number(to) - asked + 1) : PART }
}

/** Whether a file says itself how its letters are written, which what the answer says would overrule. */
function namesCharset(type: string, bytes: Uint8Array): boolean {
  if (!/html|css|xml/.test(type)) return false
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).replace(/<!--[^]*?-->/g, '')
  if (/^@charset "/.test(start) || /^<\?xml[^>]*\sencoding=/.test(start)) return true
  return type.startsWith('text/html') && /<meta[^>]*charset\s*=/i.test(start)
}

function notice(status: number, text: string): Response {
  const safe = text.replace(/[&<>]/g, char => `&#${char.charCodeAt(0)};`)
  return new Response(`<!doctype html><meta name="color-scheme" content="light dark"><p style="font:14px system-ui;margin:2em">${safe}</p>`, {
    status, headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' },
  })
}

function explain(problem: PageProblem, path: string, folders: string[], isRemote: boolean): string {
  switch (problem) {
    case 'missing': return `No such file${isRemote ? ' on the server this workspace is on' : ''}: ${path}`
    case 'no-index': return `This folder has no index.html; give the path of a file in it: ${path}`
    case 'secret': return `The app does not open files that may hold secrets: ${path}`
    case 'outside': return [
      `The browser can only open files in the folders of this workspace, and this is not in one: ${path}`,
      folders.length > 0 ? `Those are: ${folders.slice(0, 10).join(', ')}, and the folder of this session.` : 'The folder of this session is one.',
      isRemote ? 'Copy or write the file there.' : 'Copy or write the file there, or use a file:// URL.',
    ].join(' ')
  }
}
