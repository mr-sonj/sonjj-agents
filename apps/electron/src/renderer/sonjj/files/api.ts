import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import type { FileOperation, FileOperations, FilesRequest, GitPending } from '@craft-agent/shared/sonjj/files/types'
import { shownDots } from './shown-dots'

export type FilesApi = <Op extends FileOperation>(op: Op, request: FileOperations[Op]['request']) => Promise<FileOperations[Op]['result']>

export const filesApi = (workspaceId: string): FilesApi =>
  async (op, request) => {
    // Links and names are looked for where the tree shows files
    const shown = SEARCHING.has(op) ? { shown: [...shownDots(workspaceId)] } : {}
    const ask = (request: FilesRequest) => window.electronAPI.sonjjFiles(workspaceId, request)
    return await finished(ask({ op, ...shown, ...request } as FilesRequest), id => ask({ op: 'gitWait', id })) as never
  }

export async function finished(first: Promise<unknown>, wait: (id: string) => Promise<unknown>): Promise<unknown> {
  let answer = await first
  while (isPending(answer)) answer = await wait(answer.pending)
  return answer
}

/** A push or a model can take longer than one request may */
const isPending = (answer: unknown): answer is GitPending => typeof answer === 'object' && answer !== null && 'pending' in answer

const SEARCHING = new Set<FileOperation>(['resolveLink', 'search', 'searchText', 'attach', 'backlinks', 'graph', 'templates', 'linksTo', 'renameAndUpdate'])

/** False for a server from before the file explorer. */
export const hasFileExplorer = () => window.electronAPI.isChannelAvailable(RPC_CHANNELS.sonjj.FILES)
