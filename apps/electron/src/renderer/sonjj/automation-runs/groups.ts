import { atom } from 'jotai'
import type { AutomationOrigin } from '@craft-agent/shared/sonjj/automation-runs'
import { automationsAtom } from '@/atoms/automations'
import { sessionMetaMapAtom, type SessionMeta } from '@/atoms/sessions'
import type { EntityListGroup } from '@/components/ui/entity-list'

const PREFIX = 'automation-'
/** Runs of automations that are no longer there */
const DELETED = `${PREFIX}__deleted__`

export interface RunGrouping {
  /** The group a chat belongs to */
  keyOf: (chat: SessionMeta) => string
  /** Name of the automation; undefined for the group of the deleted ones */
  nameOf: (key: string) => string | undefined
}

export function groupByAutomation(
  automations: readonly { id: string; name: string }[],
  chats: ReadonlyMap<string, SessionMeta>,
): RunGrouping {
  const names = new Map(automations.map(({ id, name }) => [`${PREFIX}${id}`, name]))
  const keyByName = new Map<string, string>()
  for (const [key, name] of names) if (!keyByName.has(name)) keyByName.set(name, key)

  const keyOfOrigin = ({ automationId, automationName }: AutomationOrigin) => {
    const key = automationId ? `${PREFIX}${automationId}` : keyByName.get(automationName ?? '')
    return key && names.has(key) ? key : DELETED
  }
  return {
    nameOf: key => names.get(key),
    // A nested chat goes with the run it is in, also when a filter hides that one
    keyOf: chat => {
      const passed = new Set<string>()
      let at: SessionMeta | undefined = chat
      let origin = chat.triggeredBy
      while (at?.parentSessionId && !passed.has(at.id)) {
        passed.add(at.id)
        at = chats.get(at.parentSessionId)
        origin = at?.triggeredBy ?? origin
      }
      return keyOfOrigin(origin ?? {})
    },
  }
}

export const runGroupingAtom = atom<RunGrouping>(get => groupByAutomation(get(automationsAtom), get(sessionMetaMapAtom)))

/** The groups of a list, the automation that ran last first and the deleted ones at the end. */
export function runGroups<Row extends { groupItem: SessionMeta }>(
  rows: readonly Row[],
  /** All chats of the list, newest first, also those not loaded yet or in a collapsed group */
  chats: readonly SessionMeta[],
  collapsed: readonly { key: string; count: number }[],
  grouping: RunGrouping,
  deletedLabel: string,
): EntityListGroup<Row>[] {
  const keys = [...new Set(chats.map(grouping.keyOf))]
  const ordered = [...keys.filter(key => key !== DELETED), ...keys.filter(key => key === DELETED)]
  const counts = new Map(collapsed.map(({ key, count }) => [key, count]))
  const rowsByKey = new Map<string, Row[]>(ordered.map(key => [key, []]))
  for (const row of rows) rowsByKey.get(grouping.keyOf(row.groupItem))?.push(row)
  return ordered.map(key => ({
    key,
    label: grouping.nameOf(key) ?? deletedLabel,
    items: rowsByKey.get(key)!,
    collapsible: ordered.length > 1,
    ...(counts.has(key) ? { collapsedCount: counts.get(key) } : {}),
  }))
}
