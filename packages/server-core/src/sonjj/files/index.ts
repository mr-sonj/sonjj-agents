/** File explorer: reading and changing files in the workspace's working directory. */

import { getWorkspaceOrThrow } from '@craft-agent/server-core/handlers'
import type { RpcServer } from '@craft-agent/server-core/transport'
import { getWorkspaces } from '@craft-agent/shared/config'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import type { FileEntry, FilesRequest, FilesResult, WriteResult } from '@craft-agent/shared/sonjj/files/types'
import type { TeamRequest } from '@craft-agent/shared/sonjj/team/types'
import type { HandlerDeps } from '../../handlers/handler-deps'
import { listSaved, openFileLists } from '../file-lists'
import { isGitRequest, runGit } from '../git'
import { inTime, wait } from '../git/jobs'
import { isNoteTasksRequest, runNoteTasks, statusSetter } from '../note-tasks'
import { isOpenInBrowserRequest, runOpenInBrowser } from '../open-in-browser'
import { trashFromShell } from '../shared/trash'
import { isTeamRequest, openTeam, runTeam, savedFile } from '../team'
import { chatsFollow } from './moved-folder'
import { Explorer, workspaceFolder } from './operations'

export function registerFileExplorerHandlers(server: RpcServer, deps: HandlerDeps): void {
  openTeam(deps.platform)
  openFileLists(deps.platform)
  server.handle(RPC_CHANNELS.sonjj.TEAM_HERE, async (_ctx, request: TeamRequest | { op: 'gitWait'; id: string }) =>
    request.op === 'gitWait' ? wait(request.id) : inTime(runTeam(request)))
  server.handle(RPC_CHANNELS.sonjj.FILES, async (_ctx, workspaceId: string, request: FilesRequest): Promise<FilesResult> => {
    const { rootPath } = getWorkspaceOrThrow(workspaceId)
    // A chat may have a folder where the workspace has none
    if (isOpenInBrowserRequest(request)) return runOpenInBrowser({ id: workspaceId, rootPath }, deps.sessionManager, request)
    // Joining is how a workspace gets its folder
    if (isTeamRequest(request)) return inTime(runTeam(request))
    const root = workspaceFolder(rootPath)
    if (request.op === 'root') return root
    if (!root) throw new Error('The workspace has no working directory')
    const explorer = new Explorer(root.path, rootPath, deps.platform.trashItem ?? trashFromShell)
    const complete = (prompt: string) => deps.sessionManager.runUtilityCompletion(workspaceId, prompt)
    if (isNoteTasksRequest(request)) return inTime(runNoteTasks(root.path, rootPath, explorer, request, complete, statusSetter(rootPath, deps.sessionManager)))
    // Reading every note, or changing the links in many, can take longer than one request may
    if (!isGitRequest(request)) {
      const follow = request.op === 'rename' || request.op === 'renameAndUpdate'
        ? chatsFollow(request.path, deps.sessionManager, [rootPath, ...getWorkspaces().map(workspace => workspace.rootPath)]) : null
      const work = explorer.run(request).then(result => {
        // Before the app hears of it, and looks for the folder of its chat. The folder moved, whatever goes wrong here
        try {
          follow?.(request.op === 'rename' ? (result as FileEntry).path : (result as { entry: FileEntry }).entry.path)
        } catch (error) {
          deps.platform.logger.error('The chats did not follow a folder that moved:', error)
        }
        return result
      })
      // Only what was written: a refused text is not this computer's
      if (request.op === 'write') work.then(result => { if ('version' in (result as WriteResult)) { savedFile(request.path, request.text); listSaved(request.path, request.text) } }, () => {})
      return inTime(work)
    }
    if (request.op === 'gitWait') return wait(request.id)
    return inTime(runGit(root.path, explorer, request, complete))
  })
}
