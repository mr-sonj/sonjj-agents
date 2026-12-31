/** Old versions of files: what Syncthing kept when another machine changed or deleted them, and what merging replaced. */

import type { OldVersion } from '@craft-agent/shared/sonjj/team/types'
import type { Client } from './client'

const SHOWN = 500

export async function oldVersions(client: Client, folder: string): Promise<OldVersion[]> {
  const found = await client.get<Record<string, { versionTime: string; size: number }[]> | null>(`folder/versions?${new URLSearchParams({ folder })}`)
  return Object.entries(found ?? {})
    .filter(([path]) => !path.startsWith('.sonjj/'))
    .flatMap(([path, versions]) => versions.map(({ versionTime, size }) => ({ path, time: versionTime, size })))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
    .slice(0, SHOWN)
}

/** Answers the files that could not be put back. What they hold now becomes an old version itself. */
export async function putBack(client: Client, folder: string, versions: Pick<OldVersion, 'path' | 'time'>[]): Promise<string[]> {
  const failed = await client.post<Record<string, string> | null>(
    `folder/versions?${new URLSearchParams({ folder })}`, Object.fromEntries(versions.map(({ path, time }) => [path, time])))
  return Object.keys(failed ?? {})
}
