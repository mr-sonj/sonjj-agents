import type { PermissionRequest } from '../../../shared/types'

/** By session, oldest first */
type Pending = Map<string, PermissionRequest[]>

/**
 * The prompts that wait, once the server has told which: its list, without those answered since we
 * asked (`resolved`), and with those that came in since. One we held when asking (`known`) that the
 * server no longer lists was answered elsewhere.
 */
export function reconcilePending(
  prev: Pending,
  fetched: readonly PermissionRequest[],
  sinceAsked: { known: ReadonlySet<string>; resolved: ReadonlySet<string> },
): Pending {
  const listed = new Set(fetched.map(request => request.requestId))
  const cameIn = [...prev.values()].flat().filter(({ requestId }) => !listed.has(requestId) && !sinceAsked.known.has(requestId))
  const next: Pending = new Map()
  for (const request of [...fetched, ...cameIn]) {
    if (sinceAsked.resolved.has(request.requestId)) continue
    const queue = next.get(request.sessionId)
    if (queue) queue.push(request)
    else next.set(request.sessionId, [request])
  }
  return next
}

/**
 * The prompts of a chat whose turn ended. An agent that still runs in the background may wait for
 * one, and only the server knows: `askServer` updates them, or returns false when it can't tell.
 */
export async function promptsAfterTurn(
  turn: { backgroundTasksAlive?: boolean },
  askServer: () => Promise<boolean>,
  drop: () => void,
): Promise<void> {
  if (turn.backgroundTasksAlive && await askServer()) return
  drop()
}
