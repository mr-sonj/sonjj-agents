/** Who started a chat, when an automation did. */
export interface AutomationOrigin {
  automationName?: string
  /** Matcher id of the automation that created the session (loop guard: it never re-triggers itself). */
  automationId?: string
  event?: string
  timestamp?: number
  /** 1 for a session an automation created from a user event; +1 per automation-created hop. */
  depth?: number
  /** The last turn failed or stopped for something only the user can do, and they have not looked yet. */
  failed?: boolean
  /** The user wrote in the chat since: it is theirs now. */
  adopted?: boolean
}

export interface RunChat {
  id: string
  parentSessionId?: string
  triggeredBy?: AutomationOrigin
  lastMessageRole?: string
  hasUnread?: boolean
}

export interface RunPlaces {
  /** Chats an automation started, and the chats nested under them */
  runs: ReadonlySet<string>
  /** Of `runs`: nothing to do there, so All Sessions leaves them out */
  quiet: ReadonlySet<string>
  /** Of `runs`: the chats that failed or wait for the user */
  attention: ReadonlySet<string>
}

function rootOf<T extends RunChat>(chat: T, byId: ReadonlyMap<string, T>): T {
  const passed = new Set<string>()
  let root = chat
  while (root.parentSessionId && !passed.has(root.id)) {
    passed.add(root.id)
    const parent = byId.get(root.parentSessionId)
    if (!parent) break
    root = parent
  }
  return root
}

/** Sorts out the runs of automations. A nested chat goes where its topmost parent goes. */
export function placeRuns(chats: Iterable<RunChat>, awaitsPermission: (id: string) => boolean): RunPlaces {
  const byId = new Map<string, RunChat>()
  for (const chat of chats) byId.set(chat.id, chat)

  const runs = new Set<string>()
  const attention = new Set<string>()
  const quiet = new Set<string>()
  const loudRoots = new Set<string>()
  const rootIds = new Map<string, string>()
  for (const chat of byId.values()) {
    const root = rootOf(chat, byId)
    if (!root.triggeredBy) continue
    runs.add(chat.id)
    rootIds.set(chat.id, root.id)
    if (root.triggeredBy.adopted) {
      loudRoots.add(root.id)
    } else if (chat.triggeredBy?.failed || chat.lastMessageRole === 'plan' || awaitsPermission(chat.id)) {
      attention.add(chat.id)
      loudRoots.add(root.id)
    }
  }
  for (const [id, rootId] of rootIds) if (!loudRoots.has(rootId)) quiet.add(id)
  return { runs, quiet, attention }
}

/** Whether the chat counts toward the unread badge. */
export function countsAsUnread(chat: RunChat, places: RunPlaces): boolean {
  if (places.quiet.has(chat.id)) return false
  return places.attention.has(chat.id) || chat.hasUnread === true
}
