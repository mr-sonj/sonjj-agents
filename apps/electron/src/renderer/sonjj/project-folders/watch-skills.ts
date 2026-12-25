import type { LoadedSkill } from '@craft-agent/shared/skills/types'
import type { ElectronAPI } from '../../../shared/types'

/**
 * The skills of a chat in `workingDirectory` and of `projectId`, now and whenever skills change. The list
 * sent with a change has only the workspace's, so it is asked for again. Returns the stop function.
 */
export function watchSkills(
  api: Pick<ElectronAPI, 'getSkills' | 'onSkillsChanged'>,
  workspaceId: string,
  workingDirectory: string | undefined,
  projectId: string | undefined,
  onSkills: (skills: LoadedSkill[]) => void,
  onError?: (error: unknown) => void,
): () => void {
  let latest = 0
  const load = () => {
    const request = ++latest
    api.getSkills(workspaceId, workingDirectory ?? null, projectId ?? null)
      .then(skills => { if (request === latest) onSkills(skills || []) })
      .catch(err => {
        console.error('[Chat] Failed to load skills:', err)
        if (request === latest) onError?.(err)
      })
  }
  load()
  const unsubscribe = api.onSkillsChanged(changed => { if (changed === workspaceId) load() })
  return () => {
    latest = -1
    unsubscribe()
  }
}
