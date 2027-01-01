import { useCallback, useRef } from 'react'
import { useStore } from 'jotai'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { pagesProjectFilterAtom } from '@/atoms/pages'
import { projectsAtom } from '@/atoms/projects'
import { navigate, routes } from '@/lib/navigate'

/** New Page and Ask an agent, as in the library. */
export function usePagesTabActions(workspaceId: string | null | undefined) {
  const { t } = useTranslation()
  const store = useStore()
  const creating = useRef(false)

  const createPage = useCallback(async () => {
    // A double click makes one page
    if (!workspaceId || creating.current) return
    creating.current = true
    try {
      // In the project the library is filtered to, or the new page would not be listed there. Only a
      // project of this workspace: the library forgets the filter of another one when it opens.
      const projectId = store.get(pagesProjectFilterAtom).find(id => store.get(projectsAtom).some(project => project.config.id === id))
      const created = await window.electronAPI.createPage(workspaceId, { name: t('pages.newPage'), kind: 'interactive', ...(projectId ? { projectId } : {}) })
      navigate(routes.view.pages(created.slug))
    } catch (err) {
      toast.error(t('toast.pageCreateFailed'), { description: err instanceof Error ? err.message : String(err) })
    } finally {
      creating.current = false
    }
  }, [workspaceId, store, t])

  const askAgent = useCallback(() => {
    navigate(routes.action.newSession({ input: t('pages.askAgentPrompt') }))
  }, [t])

  return { createPage, askAgent }
}
