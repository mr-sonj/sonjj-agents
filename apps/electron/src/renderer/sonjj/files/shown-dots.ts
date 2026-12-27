/** Which names starting with a dot the tree shows, per workspace. */

const keyOf = (workspaceId: string) => `sonjj-files-dots:${workspaceId}`

export function shownDots(workspaceId: string): ReadonlySet<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(keyOf(workspaceId)) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

export function toggleShownDot(workspaceId: string, name: string): ReadonlySet<string> {
  const names = new Set(shownDots(workspaceId))
  if (!names.delete(name)) names.add(name)
  localStorage.setItem(keyOf(workspaceId), JSON.stringify([...names]))
  return names
}
