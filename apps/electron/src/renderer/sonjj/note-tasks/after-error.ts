/** What to show once the tasks could not be read. */

import type { NoteTasks } from './store'

/** Only a server from before the tasks, or no working directory, means that there are none. */
export function hasNoTasks(error: unknown): boolean {
  return /Unknown file operation|has no working directory/.test(String(error))
}

/** Anything else, such as a lost connection, passes: what is on screen stays. */
export function afterError(known: NoteTasks, error: unknown): NoteTasks {
  if (hasNoTasks(error)) return { settings: null, list: null, error: null }
  return { ...known, error: error instanceof Error ? error.message : String(error) }
}
