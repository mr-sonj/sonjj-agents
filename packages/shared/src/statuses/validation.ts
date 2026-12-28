/**
 * Status Validation
 *
 * Runtime validation for session status IDs.
 * Ensures sessions never reference a status that does not exist.
 */

import { isValidStatusId } from './storage.ts';

/**
 * Validate and normalize a session's status
 * No status stays no status: a chat is a todo only once someone makes it one.
 * A status that no longer exists returns 'todo' as fallback
 *
 * @param workspaceRootPath - Workspace root path
 * @param sessionStatus - Status ID to validate
 * @returns Valid status ID (or 'todo' fallback), undefined when the session has none
 */
export function validateSessionStatus(
  workspaceRootPath: string,
  sessionStatus: string | undefined
): string | undefined {
  if (!sessionStatus) return undefined;

  // Check if status exists in workspace config
  if (isValidStatusId(workspaceRootPath, sessionStatus)) {
    return sessionStatus;
  }

  // Invalid status - log warning and fallback to 'todo'
  console.warn(
    `[validateSessionStatus] Invalid status '${sessionStatus}' for workspace, ` +
    `falling back to 'todo'. The status may have been deleted.`
  );

  return 'todo';
}
