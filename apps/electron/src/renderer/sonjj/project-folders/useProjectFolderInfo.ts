import * as React from 'react'
import type { LoadedProject } from '@craft-agent/shared/projects/types'
import type { ProjectFolderInfo } from '@craft-agent/shared/sonjj/project-folders/types'

/** The AGENTS.md and skills of a project's own folder; null for a project without one. Read again whenever the project is. */
export function useProjectFolderInfo(workspaceId: string | undefined, project: LoadedProject | null): ProjectFolderInfo | null {
  const [info, setInfo] = React.useState<ProjectFolderInfo | null>(null)
  React.useEffect(() => {
    setInfo(null)
    if (!workspaceId || !project?.contentFolder) return
    let current = true
    window.electronAPI.getProjectFolderInfo(workspaceId, project.config.slug)
      .then(result => { if (current) setInfo(result) })
      .catch(err => console.error('[useProjectFolderInfo] Failed to load:', err))
    return () => { current = false }
  }, [workspaceId, project])
  return info
}
