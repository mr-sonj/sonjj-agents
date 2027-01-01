/** Agents on two machines do not change the same shared file at the same time. */

import { homedir } from 'node:os'
import { resolve } from 'node:path'

type Guard = (path: string) => Promise<string | null>
interface Call { toolName: string; input: Record<string, unknown>; workingDirectory?: string }

const WRITES = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
let guard: Guard | null = null

/** Set by the server when folders are shared; until then nothing is checked. It answers why a file should be left alone. */
export function setWriteGuard(next: Guard | null): void {
  guard = next
}

/** For what the app itself writes. Null when nobody else is in the file. */
export const whyLeaveAlone = async (path: string): Promise<string | null> => guard ? guard(path).catch(() => null) : null

/** Turns an allowed write into a refused one while someone else is changing that file */
export async function checkSharedFile<Result extends { type: string }>(result: Result, call: Call): Promise<Result | { type: 'block'; reason: string }> {
  if (!guard || !WRITES.has(call.toolName) || !['allow', 'modify', 'prompt'].includes(result.type)) return result
  const path = call.input.file_path ?? call.input.notebook_path ?? call.input.path
  if (typeof path !== 'string' || !path) return result
  try {
    const reason = await guard(resolve(call.workingDirectory ?? '.', path.replace(/^~(?=$|[\\/])/, () => homedir())))
    return reason ? { type: 'block', reason } : result
  } catch {
    // Sharing in trouble must not stop work on this machine
    return result
  }
}
