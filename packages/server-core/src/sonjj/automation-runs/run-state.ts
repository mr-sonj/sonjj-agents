import type { AutomationOrigin } from '@craft-agent/shared/sonjj/automation-runs'

export interface RunStateChanges {
  failed?: boolean
  adopted?: boolean
}

/** The origin with `changes` applied; the same object when nothing changes. Flags that are off are left out. */
export function withRunState(origin: AutomationOrigin, changes: RunStateChanges): AutomationOrigin {
  const { failed: wasFailed = false, adopted: wasAdopted = false, ...rest } = origin
  const { failed = wasFailed, adopted = wasAdopted } = changes
  if (failed === wasFailed && adopted === wasAdopted) return origin
  return { ...rest, ...(failed ? { failed } : {}), ...(adopted ? { adopted } : {}) }
}

const NOTICES = new Set(['info', 'status', 'warning'])

/**
 * Whether a turn that ended for `reason` failed: it threw, or the last thing said in it is an error.
 * Backends report most errors as an event and then complete the turn.
 */
export function turnFailed(reason: 'complete' | 'interrupted' | 'error' | 'timeout', messages: readonly { role: string }[]): boolean {
  if (reason === 'error') return true
  return reason === 'complete' && messages.findLast(message => !NOTICES.has(message.role))?.role === 'error'
}
