import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import type { FileOperation, FileOperations, FilesRequest } from '@craft-agent/shared/sonjj/files/types'
import { shownDots } from './shown-dots'

export type FilesApi = <Op extends FileOperation>(op: Op, request: FileOperations[Op]['request']) => Promise<FileOperations[Op]['result']>

export const filesApi = (workspaceId: string): FilesApi =>
  async (op, request) => {
    // Links and names are looked for where the tree shows files
    const shown = SEARCHING.has(op) ? { shown: [...shownDots(workspaceId)] } : {}
    return await window.electronAPI.sonjjFiles(workspaceId, { op, ...shown, ...request } as FilesRequest) as never
  }

const SEARCHING = new Set<FileOperation>(['resolveLink', 'search', 'backlinks'])

/** False for a server from before the file explorer. */
export const hasFileExplorer = () => window.electronAPI.isChannelAvailable(RPC_CHANNELS.sonjj.FILES)
