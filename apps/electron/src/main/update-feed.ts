/**
 * Where this fork's app updates come from.
 *
 * Only release builds carry the fork's feed (scripts/apply-branding.ts --release-version). Any
 * other build either has no feed or still has Craft's in its app-update.yml, and must not use it:
 * it would replace the modded app with the official release.
 */

import { readFileSync } from 'fs'
import { join } from 'path'

/** The fork's releases page, opened by "Check for updates" in builds that cannot update themselves. */
export const RELEASES_URL = 'https://github.com/mr-sonj/sonjj-agents/releases'

/** GitHub redirects this to the files of the newest release (latest-mac.yml, the zip, ...). */
export const UPDATE_FEED_URL = `${RELEASES_URL}/latest/download`

/** True when the packaged app's app-update.yml, written by electron-builder, points at the fork's feed. */
export function hasForkUpdateFeed(resourcesPath: string): boolean {
  let config: string
  try {
    config = readFileSync(join(resourcesPath, 'app-update.yml'), 'utf8')
  } catch {
    return false
  }
  const url = config.match(/^url: *['"]?([^'"\s]+)/m)?.[1]
  return url === UPDATE_FEED_URL
}
