/** Showing files of the workspace in the built-in browser. */

import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { isWebPage, showsInBrowser } from '@craft-agent/shared/sonjj/open-in-browser/types'

export { isWebPage }

/** The Web UI has no browser of its own, nor has an app all of whose calls go to a server (`CRAFT_SERVER_URL`). */
export const hasBrowser = () =>
  window.electronAPI.getRuntimeEnvironment() === 'electron' && window.electronAPI.isChannelAvailable(RPC_CHANNELS.browserPane.CREATE)

export const canOpenInBrowser = (path: string) => hasBrowser() && showsInBrowser(path)

/** The window each file was opened in, and at which address. */
const windows = new Map<string, { id: string; url: string }>()

const withoutPart = (url: string) => url.replace(/#.*$/, '')

/** Those being opened, for a double click to open one window */
const opening = new Map<string, Promise<void>>()

/** The page is there, but did not finish loading, or went on to another by itself */
const isUnfinished = (error: unknown) =>
  /ERR_ABORTED \(|timed out after \d|Request timeout:/.test(error instanceof Error ? error.message : String(error))

/** Show a file, loaded again when it is already there. Throws when it cannot be shown. `patience`: how long until a page that still loads is shown. */
export function openInBrowser(path: string, workspaceId: string, patience = 1000): Promise<void> {
  const key = `${workspaceId}\n${path}`
  let job = opening.get(key)
  if (!job) opening.set(key, job = open(key, path, patience).finally(() => opening.delete(key)))
  return job
}

async function open(key: string, path: string, patience: number): Promise<void> {
  const { browserPane } = window.electronAPI
  const find = async (id: string) => (await browserPane.list()).find(item => item.id === id)
  const known = windows.get(key)
  const last = known && await find(known.id)
  // Not one that has gone on to another page, or that an agent works in
  const isThere = !!last && !last.agentControlActive && withoutPart(last.url) === withoutPart(known!.url)
  const id = isThere ? last.id : await browserPane.create({ show: false })
  let isShown = false
  const show = () => {
    if (isShown) return
    isShown = true
    return browserPane.focus(id)
  }
  const timer = setTimeout(() => void show()?.catch(() => {}), patience)
  try {
    const { url } = await browserPane.navigate(id, path)
    windows.set(key, { id, url })
  } catch (error) {
    const now = isUnfinished(error) ? await find(id) : undefined
    if (!now || now.url === 'about:blank') {
      if (!isThere) await browserPane.destroy(id)
      throw error
    }
    windows.set(key, { id, url: now.url })
  } finally {
    clearTimeout(timer)
  }
  await show()
}
