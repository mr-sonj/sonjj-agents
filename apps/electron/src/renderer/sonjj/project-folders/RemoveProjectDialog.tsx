/** Removing a project kept in a folder of the user's own; its folder stays unless the user ticks it. */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import type { LoadedProject } from '@craft-agent/shared/projects/types'
import type { ProjectFolderInfo } from '@craft-agent/shared/sonjj/project-folders/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useRegisterModal } from '@/context/ModalContext'

interface RemoveProjectDialogProps {
  workspaceId: string
  project: LoadedProject
  onClose: () => void
  onRemoved?: () => void
}

export function RemoveProjectDialog({ workspaceId, project, onClose, onRemoved }: RemoveProjectDialogProps) {
  const { t } = useTranslation()
  const { slug, name } = project.config
  const [info, setInfo] = React.useState<ProjectFolderInfo | null>(null)
  const [deleteFolder, setDeleteFolder] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const close = () => { if (!busy) onClose() }
  useRegisterModal(true, close)

  React.useEffect(() => {
    window.electronAPI.getProjectFolderInfo(workspaceId, slug)
      .then(setInfo)
      .catch(err => console.error('[RemoveProjectDialog] Failed to load the folder:', err))
  }, [workspaceId, slug])

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await window.electronAPI.deleteProject(workspaceId, slug, deleteFolder)
      onClose()
      onRemoved?.()
    } catch (err) {
      console.error('[RemoveProjectDialog] Failed to remove:', err)
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={isOpen => !isOpen && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('projectFolders.removeTitle', { name })}</DialogTitle>
          <DialogDescription>{t('projectFolders.removeDesc')}</DialogDescription>
        </DialogHeader>

        {!project.contentFolderMissing && (
          <label className="flex items-start gap-2.5">
            <input
              type="checkbox"
              className="mt-0.5 accent-accent"
              checked={deleteFolder}
              disabled={busy || !info || !!info.sharedWith}
              onChange={e => setDeleteFolder(e.target.checked)}
            />
            <span className="min-w-0 flex-1">
              <span className="block text-label text-foreground">{t('projectFolders.removeFolder')}</span>
              <span className="block font-mono text-mono-ui text-secondary [overflow-wrap:anywhere]">{project.contentFolder}</span>
              <span className="mt-1 block text-label-sm text-tertiary [overflow-wrap:anywhere]">
                {info?.sharedWith ? t('projectFolders.removeFolderShared', { path: info.sharedWith }) : t('projectFolders.removeFolderHint')}
              </span>
            </span>
          </label>
        )}
        {error && <p className="text-label-sm text-destructive [overflow-wrap:anywhere]">{t('projectInfo.deleteFailed')}: {error}</p>}

        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close}>{t('common.cancel')}</Button>
          <Button variant="danger-solid" disabled={busy} onClick={() => void remove()}>
            {t(deleteFolder ? 'projectFolders.removeBoth' : 'projectFolders.remove')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
