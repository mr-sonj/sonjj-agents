/** Sharing folders: one for the whole server, whatever the number of workspaces. */

import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { homedir, networkInterfaces, userInfo } from 'node:os'
import { join } from 'node:path'
import { CONFIG_DIR, getWorkspaces } from '@craft-agent/shared/config'
import { setWriteGuard } from '@craft-agent/shared/sonjj/team/guard'
import { readInvite } from '@craft-agent/shared/sonjj/team/invite'
import type { TeamRequest, TeamResult } from '@craft-agent/shared/sonjj/team/types'
import type { PlatformServices } from '../../runtime/platform'
import { trashFromShell } from '../shared/trash'
import { Team } from './team'

/** How long a file stays an agent's after its last change: agents often change one file several times */
const AGENT_MS = 45_000

let team: Team | null = null

function program(resources: string): string | null {
  const name = process.platform === 'win32' ? 'syncthing.exe' : 'syncthing'
  // The app keeps its programs by platform, under the folder it names here; the server package has one platform, in `resources`
  const app = process.env.CRAFT_RESOURCES_BASE
  const places = [process.env.SONJJ_SYNCTHING, app && join(app, 'resources', 'bin', `${process.platform}-${process.arch}`, name), join(resources, 'bin', name)]
  return places.find(path => path && existsSync(path)) ?? null
}

const addresses = () => Object.values(networkInterfaces()).flat()
  .filter(item => item && !item.internal && item.family === 'IPv4' && !item.address.startsWith('169.254.')).map(item => item!.address)

export function agentGuard(sharing: Pick<Team, 'whoEdits' | 'arrived' | 'editing'>, lasts = AGENT_MS) {
  const claims = new Map<string, ReturnType<typeof setTimeout>>()
  return async (path: string): Promise<string | null> => {
    const who = await sharing.whoEdits(path)
    if (who) return `${who} is changing this file on another computer right now. Do other work first, then read the file again and retry.`
    if (!await sharing.arrived(path)) return 'A newer version of this file is still arriving from another computer. Read the file again in a moment, then retry.'
    clearTimeout(claims.get(path))
    // First, so that the claim ends also when telling the others fails
    const timer = setTimeout(() => {
      claims.delete(path)
      sharing.editing(path, false, 'agent').catch(() => {})
    }, lasts)
    timer.unref?.()
    claims.set(path, timer)
    await sharing.editing(path, true, 'agent')
    return null
  }
}

/** Chats and sources, for a workspace that was made in the folder itself */
const appData = () => getWorkspaces().filter(({ remoteServer }) => !remoteServer)
  .flatMap(({ rootPath }) => ['config.json', 'events.jsonl', 'sessions', 'sources'].map(name => join(rootPath, name)))

export function openTeam(platform: PlatformServices): void {
  const binary = program(platform.resourcesPath)
  if (team || !binary) return
  team = new Team({
    dir: join(CONFIG_DIR, 'team'), binary, hosts: addresses, appData, trash: platform.trashItem ?? trashFromShell,
    log: (message, error) => platform.logger.error(`[team] ${message}`, error),
  })
  setWriteGuard(agentGuard(team))
  team.open().catch(error => platform.logger.error('[team] Sharing does not start', error))
}

/** After Files saved something, so that the others get it at once */
export const savedFile = (path: string, text: string): void => { team?.saved(path, text).catch(() => {}) }

/** Renaming or removing one of these would end sharing without a word */
export const sharedFolders = (): string[] => team?.folders() ?? []

export const isTeamRequest = (request: { op: string }): request is TeamRequest => request.op.startsWith('team')

/** A folder that is not there yet, or has nothing in it */
async function placeFor(name: string): Promise<string> {
  const safe = name.replace(/[\p{C}<>:"/\\|?*]/gu, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80) || 'Shared'
  for (let number = 1; ; number++) {
    const path = join(homedir(), 'Shared', number === 1 ? safe : `${safe} ${number}`)
    if (!(await readdir(path).catch(() => [])).length) return path
  }
}

const nameOfUser = () => { try { return userInfo().username } catch { return '' } }

export async function runTeam(request: TeamRequest): Promise<TeamResult> {
  if (!team) {
    if (request.op === 'teamDraft') return false
    if (request.op === 'teamList' || request.op === 'teamSkipped' || request.op === 'teamWho' || request.op === 'teamHere' || request.op === 'teamEditing') return null
    throw new Error('This computer cannot share folders')
  }
  switch (request.op) {
    case 'teamList': return team.list()
    case 'teamShare': return team.share(request.path, { ...request, me: request.me.trim() || nameOfUser() })
    case 'teamRevoke': await team.revoke(request.id, request.device); return null
    case 'teamUnshare': await team.unshare(request.id); return null
    case 'teamSkip': await team.skip(request.id, request.skip); return null
    case 'teamSkipped': return team.skippedEverywhere()
    case 'teamSkipEverywhere': await team.skipEverywhere(request.skip); return null
    case 'teamResolve': await team.resolve(request.id, request.copy, request.keep); return null
    case 'teamVersions': return team.versionsOf(request.id)
    case 'teamPutBack': return team.putBack(request.id, request.versions)
    case 'teamHere': return { me: nameOfUser(), into: await placeFor(request.name) }
    case 'teamLeave': await team.leave(request.id); return null
    case 'teamWho': return team.whoEdits(request.path)
    case 'teamEditing': await team.editing(request.path, request.now); return null
    case 'teamDraft': return team.draft(request.path, request.base, request.text)
    case 'teamJoin': {
      const invite = readInvite(request.link)
      if (!invite) throw new Error('This link is not complete')
      return team.join(invite, request)
    }
  }
}
