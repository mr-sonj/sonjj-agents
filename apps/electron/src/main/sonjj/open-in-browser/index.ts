/** Opening files of a workspace in the built-in browser, also when the workspace is on a server. */

import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { BrowserWindow } from 'electron'
import type { RemoteServerConfig } from '@craft-agent/core/types'
import { runOpenInBrowser } from '@craft-agent/server-core/sonjj/open-in-browser'
import type { SessionManager } from '@craft-agent/server-core/sessions'
import { getWorkspaces } from '@craft-agent/shared/config'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'
import { openRemoteClient, RemoteConnections } from '../../crafty/remote-connections'
import { FilePages, type AskWorkspace } from './file-pages'
import { ServerReads } from './server-reads'

export { isSameSite, PAGE_SCHEME, siteOrigin } from './address'
export type { FilePages } from './file-pages'

function readSecret(path = join(CONFIG_DIR, 'open-in-browser.key')): Uint8Array {
  try {
    const known = readFileSync(path)
    if (known.length === 32) return known
  } catch { /* first time */ }
  const made = randomBytes(32)
  try {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, made, { mode: 0o600 })
  } catch { /* Good until the app is closed */ }
  return made
}

/** With `CRAFT_SERVER_URL` the app has no workspaces of its own: all are on that server. */
function onlyServer(workspaceId: string): RemoteServerConfig | null {
  const url = process.env.CRAFT_SERVER_URL
  return url ? { url, token: process.env.CRAFT_SERVER_TOKEN ?? '', remoteWorkspaceId: workspaceId } : null
}

function workspaceOf(id: string) {
  const server = onlyServer(id)
  if (server) return { id, rootPath: '', server }
  const all = getWorkspaces()
  // An agent on a server gives the id the workspace has there
  const found = all.find(workspace => workspace.id === id) ?? all.find(workspace => workspace.remoteServer?.remoteWorkspaceId === id)
  return found ? { id: found.id, rootPath: found.rootPath, server: found.remoteServer ?? null } : null
}

export function createFilePages(
  getSessionManager: () => SessionManager | null,
  showProblem: (window: BrowserWindow, text: string) => void,
): FilePages {
  const servers = new ServerReads(new RemoteConnections(openRemoteClient))

  const ask: AskWorkspace = async (workspaceId, op, request) => {
    const workspace = workspaceOf(workspaceId)
    if (!workspace) throw new Error('The workspace of this page is gone')
    const whole = { op, ...request } as Parameters<typeof runOpenInBrowser>[2]
    if (workspace.server) {
      const { id, server } = workspace
      return await servers.ask(id, server, whole) as never
    }
    const sessions = getSessionManager()
    if (!sessions) throw new Error('The app is still starting')
    return await runOpenInBrowser(workspace, sessions, whole) as never
  }

  let secret: Uint8Array | null = null
  return new FilePages({
    find: id => {
      const workspace = workspaceOf(id)
      return workspace && { id: workspace.id, isRemote: !!workspace.server }
    },
    ask,
  }, () => secret ??= readSecret(), showProblem)
}
