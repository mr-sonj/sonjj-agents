import type { SessionEvent } from '../../renderer'

/**
 * The line a messaging chat gets when auto working directory moved its session, or `null` for any
 * other event (a folder the user picked in the app is not news to them).
 */
export function autoFolderNotice(event: SessionEvent): string | null {
  if (event.type !== 'working_directory_changed') return null
  return typeof event.autoFolder === 'string' && event.autoFolder ? `📁 ${event.autoFolder}` : null
}
