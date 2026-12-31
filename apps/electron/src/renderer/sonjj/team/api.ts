import type { Workspace } from '../../../shared/types'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { finished } from '../files/api'
import type { SharedFolder, TeamOperation, TeamOperations, TeamRequest } from '@craft-agent/shared/sonjj/team/types'

/** Asks this computer, whatever workspace is open: what others share arrives here. What is shared from a workspace goes through its `FilesApi`. */
export const askHere = async <Op extends TeamOperation>(op: Op, request: TeamOperations[Op]['request']): Promise<TeamOperations[Op]['result']> =>
  await finished(window.electronAPI.sonjjTeamHere({ op, ...request } as TeamRequest), id => window.electronAPI.sonjjTeamHere({ op: 'gitWait', id })) as TeamOperations[Op]['result']

/** Asks the computer that has the folder */
export type Ask = typeof askHere
export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)

/** Where the computer of the workspace on screen is; undefined when that is this one. `remote`: the address of its server */
export function serverHost(remote?: string): string | undefined {
  // The Web UI is on the server itself
  const url = remote ?? (window.electronAPI.getRuntimeEnvironment() === 'web' ? window.location.href : undefined)
  try { return url ? new URL(url).hostname.replace(/^\[|\]$/g, '') : undefined } catch { return remote }
}

/** Not in the Web UI, which has no computer of its own */
export const canJoin = () => window.electronAPI.getRuntimeEnvironment() !== 'web' && window.electronAPI.isChannelAvailable(RPC_CHANNELS.sonjj.TEAM_HERE)

/** macOS stores accents in two ways */
const plain = (path: string) => path.normalize('NFC').replaceAll('\\', '/').replace(/\/+$/, '')

/** The workspace may be opened through a link, or not */
const pathsOf = ({ path, real = path }: SharedFolder) => [plain(path), plain(real)]

export const shareOf = (shares: SharedFolder[] | null, path: string): SharedFolder | null =>
  shares?.find(share => share.state !== 'revoked' && pathsOf(share).some(own => own === plain(path))) ?? null

/** The shared folder a file is in */
export const shareWith = (shares: SharedFolder[] | null, path: string): SharedFolder | null =>
  shares?.find(share => share.state !== 'revoked' && pathsOf(share).some(own => plain(path).startsWith(`${own}/`))) ?? null

/** Whether something in this folder is shared, or it is in a shared folder itself */
export const hasShares = (shares: SharedFolder[], root: string): boolean =>
  shareWith(shares, root) !== null || shares.some(share => share.state !== 'revoked' && pathsOf(share).some(own => `${own}/`.startsWith(`${plain(root)}/`)))

/** Without those that are over; what needs somebody comes first, then by name */
export const currentShares = (shares: SharedFolder[]): SharedFolder[] => {
  const waits = (share: SharedFolder) => share.problem || share.conflicts.length ? 0 : 1
  return shares.filter(share => share.state !== 'revoked').sort((a, b) => waits(a) - waits(b) || a.name.localeCompare(b.name))
}

export type Standing = 'problem' | 'alone' | 'conflicts' | 'joining' | 'offline' | 'syncing' | 'synced'

/** The one thing to say about a share: what needs somebody first */
export function standingOf(share: SharedFolder): Standing {
  if (share.problem) return 'problem'
  if (share.conflicts.length) return 'conflicts'
  if (share.role === 'guest') return share.state === 'revoked' || !share.state ? 'offline' : share.state
  if (!share.people.length) return 'alone'
  const here = share.people.filter(person => person.connected)
  if (!here.length) return 'offline'
  return here.some(person => person.missing) ? 'syncing' : 'synced'
}

interface News { share: SharedFolder; name: string }

/** Who came in between two looks */
export function newsOf(before: SharedFolder[], after: SharedFolder[]): News[] {
  return after.flatMap((share): News[] => {
    const old = before.find(item => item.id === share.id)
    if (!old) return []
    return share.people.filter(person => !old.people.some(known => known.device === person.device)).map(({ name }) => ({ share, name }))
  })
}

const TOLD = 'sonjj-team-over'
/** Shares on this computer that are over and that the user was not told about, also when that happened while the app was busy elsewhere */
export function overNow(shares: SharedFolder[]): SharedFolder[] {
  const told = new Set((localStorage.getItem(TOLD) ?? '').split(' '))
  const over = shares.filter(share => share.state === 'revoked' && share.copy)
  // Joined again and over again is news again
  localStorage.setItem(TOLD, over.map(share => share.id).join(' '))
  return over.filter(share => !told.has(share.id))
}

const NAME = 'sonjj-team-name'
export const myName = () => localStorage.getItem(NAME) ?? ''
export const setMyName = (name: string) => localStorage.setItem(NAME, name)

/** The workspace on this computer that works in this folder */
export async function workspaceAt(path: string, except?: string): Promise<Workspace | undefined> {
  const here = (await window.electronAPI.getWorkspaces()).filter(({ id, remoteServer }) => id !== except && !remoteServer)
  const folders = await Promise.all(here.map(({ id }) => window.electronAPI.getWorkspaceSettings(id).then(settings => settings?.workingDirectory, () => undefined)))
  return here.find((_, at) => folders[at] && plain(folders[at]) === plain(path))
}

/** The folder of a workspace that was removed: a share somebody else owns has no other place in the app, and would go on syncing unseen */
export async function leaveWith(removed: string, folder?: string): Promise<void> {
  if (!folder || !canJoin()) return
  try {
    const share = shareOf(await askHere('teamList', {}), folder)
    if (share?.role !== 'guest') return
    const others = await Promise.all(pathsOf(share).map(path => workspaceAt(path, removed)))
    if (!others.some(Boolean)) await askHere('teamLeave', { id: share.id })
  } catch (error) {
    console.error('[Sharing] Could not leave the folder:', error)
  }
}
