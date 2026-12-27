/** File explorer: reading and changing files in the workspace's working directory. */

import { getWorkspaceOrThrow } from '@craft-agent/server-core/handlers'
import type { RpcServer } from '@craft-agent/server-core/transport'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import type { FilesRequest, FilesResult } from '@craft-agent/shared/sonjj/files/types'
import type { HandlerDeps } from '../../handlers/handler-deps'
import { trashFromShell } from '../shared/trash'
import { Explorer, workspaceFolder } from './operations'

export function registerFileExplorerHandlers(server: RpcServer, deps: HandlerDeps): void {
  server.handle(RPC_CHANNELS.sonjj.FILES, async (_ctx, workspaceId: string, request: FilesRequest): Promise<FilesResult> => {
    const { rootPath } = getWorkspaceOrThrow(workspaceId)
    const root = workspaceFolder(rootPath)
    if (request.op === 'root') return root
    if (!root) throw new Error('The workspace has no working directory')
    return new Explorer(root.path, rootPath, deps.platform.trashItem ?? trashFromShell).run(request)
  })
}
