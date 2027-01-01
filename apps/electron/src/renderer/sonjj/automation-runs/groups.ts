import { atom } from 'jotai'
import type { AutomationOrigin, RunPlaces } from '@craft-agent/shared/sonjj/automation-runs'
import { automationsAtom, automationsCompleteAtom } from '@/atoms/automations'
import { sessionMetaMapAtom, type SessionMeta } from '@/atoms/sessions'

/** Stands for all automations that are no longer there */
export const DELETED = 'deleted'

export interface RunGrouping {
  /** The id of the automation a chat belongs to, or DELETED */
  automationOf: (chat: SessionMeta) => string
  /** Name of the automation; undefined for the deleted ones */
  nameOf: (automationId: string) => string | undefined
}

/** When `complete` is false, an automation that is not in `automations` may still exist: its runs keep the name they have. */
export function groupByAutomation(
  automations: readonly { id: string; name: string }[],
  chats: ReadonlyMap<string, SessionMeta>,
  complete = true,
): RunGrouping {
  const names = new Map(automations.map(({ id, name }) => [id, name]))
  if (!complete) {
    for (const { triggeredBy } of chats.values()) {
      const id = triggeredBy?.automationId
      if (id && !names.has(id)) names.set(id, triggeredBy.automationName ?? id)
    }
    // Test runs have no id
    const named = new Set(names.values())
    for (const { triggeredBy } of chats.values()) {
      const name = triggeredBy?.automationName
      if (name && !triggeredBy.automationId && !named.has(name)) names.set(name, name)
    }
  }
  const idByName = new Map<string, string>()
  for (const [id, name] of names) if (!idByName.has(name)) idByName.set(name, id)

  const idOfOrigin = ({ automationId, automationName }: AutomationOrigin) => {
    const id = automationId || idByName.get(automationName ?? '')
    return id && names.has(id) ? id : DELETED
  }
  return {
    nameOf: id => names.get(id),
    // A nested chat goes with the run it is in, also when a filter hides that one
    automationOf: chat => {
      const passed = new Set<string>()
      let at: SessionMeta | undefined = chat
      let origin = chat.triggeredBy
      while (at?.parentSessionId && !passed.has(at.id)) {
        passed.add(at.id)
        at = chats.get(at.parentSessionId)
        origin = at?.triggeredBy ?? origin
      }
      return idOfOrigin(origin ?? {})
    },
  }
}

export const runGroupingAtom = atom<RunGrouping>(get => groupByAutomation(get(automationsAtom), get(sessionMetaMapAtom), get(automationsCompleteAtom)))

/** The list an id in a route stands for: that of the deleted ones when the automation is gone. */
export function listedAutomation(automationId: string, grouping: RunGrouping): string {
  return grouping.nameOf(automationId) === undefined ? DELETED : automationId
}

/** Whether a chat is a run, and one of `automationId` when that is given. */
export function isRunOf(chat: SessionMeta, automationId: string | undefined, places: RunPlaces, grouping: RunGrouping): boolean {
  return places.runs.has(chat.id) && (automationId === undefined || grouping.automationOf(chat) === listedAutomation(automationId, grouping))
}

export interface AutomationRuns {
  automationId: string
  /** Its runs and the chats nested in them, not the archived ones */
  chatIds: string[]
  /** How many of them need the user */
  attention: number
  unread: boolean
  /** When the latest one started */
  lastRun?: number
}

/**
 * The automations to list: those that start chats, and those with runs. In their own
 * order, so that a row stays where it is while runs come in; the deleted ones are at the end.
 */
export function listAutomationRuns(
  automations: readonly { id: string; actions: readonly { type: string }[] }[],
  chats: readonly SessionMeta[],
  places: RunPlaces,
  grouping: RunGrouping,
): AutomationRuns[] {
  const rows = new Map<string, AutomationRuns>()
  const rowOf = (automationId: string) => {
    let row = rows.get(automationId)
    if (!row) rows.set(automationId, row = { automationId, chatIds: [], attention: 0, unread: false })
    return row
  }
  for (const { id, actions } of automations) if (actions.some(({ type }) => type === 'prompt')) rowOf(id)
  for (const chat of chats) {
    if (!places.runs.has(chat.id)) continue
    const row = rowOf(grouping.automationOf(chat))
    row.chatIds.push(chat.id)
    if (places.attention.has(chat.id)) row.attention++
    row.unread ||= chat.hasUnread === true
    const started = chat.triggeredBy && (chat.triggeredBy.timestamp ?? chat.createdAt)
    if (started) row.lastRun = Math.max(row.lastRun ?? 0, started)
  }
  const order = new Map(automations.map(({ id }, index) => [id, index]))
  const placeOf = ({ automationId }: AutomationRuns) => order.get(automationId) ?? automations.length
  return [...rows.values()].sort((a, b) => placeOf(a) - placeOf(b))
}

/** When a run started, for a row that would only repeat the name of its automation. */
export function runStartedAt(chat: SessionMeta): number | undefined {
  const origin = chat.triggeredBy
  if (!origin || (chat.name && chat.name !== origin.automationName)) return undefined
  return origin.timestamp ?? chat.createdAt
}
