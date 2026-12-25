/**
 * New project: a name, and the folder it goes in. The name becomes a folder there, or stands for one that
 * is there already. A server without project folders gets Craft's own dialog.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { FolderOpen } from 'lucide-react'
import { toast } from 'sonner'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import type { ProjectFolderPreview } from '@craft-agent/shared/sonjj/project-folders/types'
import { CreateProjectDialog } from '@/components/projects/CreateProjectDialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useRegisterModal } from '@/context/ModalContext'
import { FolderPicker } from './FolderPicker'
import { splitFolderPath } from './split-folder-path'

interface NewProjectDialogProps {
  open: boolean
  workspaceId: string | null | undefined
  onCancel: () => void
  /** Craft's own way: a project kept in the data folder */
  onSubmit: (name: string) => void
  /** The project was made in a folder; the slug to open */
  onCreated: (slug: string) => void
}

export function NewProjectDialog({ open, workspaceId, onCancel, onSubmit, onCreated }: NewProjectDialogProps) {
  if (!open || !workspaceId) return null
  if (!window.electronAPI.isChannelAvailable(RPC_CHANNELS.projects.PREVIEW_FOLDER)) {
    return <CreateProjectDialog open onCancel={onCancel} onSubmit={onSubmit} />
  }
  return <FolderDialog workspaceId={workspaceId} onCancel={onCancel} onCreated={onCreated} />
}

const PREVIEW_DELAY_MS = 150

function FolderDialog({ workspaceId, onCancel, onCreated }: { workspaceId: string; onCancel: () => void; onCreated: (slug: string) => void }) {
  const { t } = useTranslation()
  const [name, setName] = React.useState('')
  const [location, setLocation] = React.useState('')
  // Kept with what it was asked for, so an answer to older text never counts
  const [preview, setPreview] = React.useState<{ name: string; location: string; result?: ProjectFolderPreview; error?: string } | null>(null)
  const [busy, setBusy] = React.useState(false)
  useRegisterModal(true, onCancel)

  React.useEffect(() => {
    window.electronAPI.getDefaultProjectLocation(workspaceId)
      .then(path => { if (path) setLocation(current => current || path) })
      .catch(err => console.error('[NewProjectDialog] Failed to load the default location:', err))
  }, [workspaceId])

  React.useEffect(() => {
    if (!name.trim() || !location.trim()) return
    let current = true
    const timer = setTimeout(() => {
      window.electronAPI.previewProjectFolder(workspaceId, name, location)
        .then(result => { if (current) setPreview({ name, location, result }) })
        .catch(err => {
          console.error('[NewProjectDialog] Preview failed:', err)
          if (current) setPreview({ name, location, error: err instanceof Error ? err.message : String(err) })
        })
    }, PREVIEW_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [workspaceId, name, location])

  const answer = preview && preview.name === name && preview.location === location ? preview : null
  const shown = answer?.result
  const canSubmit = !busy && !!shown && !shown.problem

  const submit = async () => {
    if (!canSubmit) return
    setBusy(true)
    try {
      onCreated((await window.electronAPI.createProjectInFolder(workspaceId, name, location)).slug)
    } catch (err) {
      console.error('[NewProjectDialog] Failed to create:', err)
      toast.error(t('projectsList.createFailed'), { description: err instanceof Error ? err.message : String(err) })
      setBusy(false)
    }
  }

  const pickExisting = (path: string) => {
    const { parent, name: folder } = splitFolderPath(path)
    if (!folder) return
    setLocation(parent)
    setName(folder)
  }

  const submitOnEnter = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    e.preventDefault()
    void submit()
  }

  return (
    <Dialog open onOpenChange={isOpen => !isOpen && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('projectsList.createDialogTitle')}</DialogTitle>
        </DialogHeader>

        <div className="min-w-0 space-y-4">
          <label className="block">
            <div className="mb-1.5 text-label font-medium text-foreground">{t('common.name')}</div>
            <Input
              autoFocus
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={t('projectsList.createDialogNamePlaceholder')}
              onKeyDown={submitOnEnter}
            />
          </label>

          <div>
            <label htmlFor="new-project-location" className="mb-1.5 block text-label font-medium text-foreground">{t('projectFolders.location')}</label>
            <div className="flex gap-2">
              <Input
                id="new-project-location"
                className="flex-1"
                value={location}
                spellCheck={false}
                onChange={e => setLocation(e.target.value)}
                placeholder={t('projectInfo.workingDirectoryPlaceholder')}
                onKeyDown={submitOnEnter}
              />
              <FolderPicker onSelect={setLocation} initialPath={location}>
                {pick => (
                  <Button size="lg" variant="secondary" onClick={pick}>
                    <FolderOpen className="size-3.5" />
                    {t('projectInfo.workingDirectoryPicker')}
                  </Button>
                )}
              </FolderPicker>
            </div>
          </div>

          <PreviewNote preview={shown} error={answer?.error} />
        </div>

        <DialogFooter className="sm:justify-between">
          <FolderPicker onSelect={pickExisting} initialPath={location}>
            {pick => <Button variant="ghost" onClick={pick}>{t('projectFolders.useExisting')}</Button>}
          </FolderPicker>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
            <Button variant="primary" disabled={!canSubmit} onClick={() => void submit()}>
              {shown?.exists && !shown.problem ? t('projectFolders.addButton') : t('projectsList.createButton')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PreviewNote({ preview, error }: { preview?: ProjectFolderPreview; error?: string }) {
  const { t } = useTranslation()
  if (error) return <p className="min-h-10 text-label-sm text-destructive [overflow-wrap:anywhere]">{error}</p>
  // Keeps its line, so the dialog does not jump while typing
  if (!preview) return <p className="min-h-10 text-label-sm" />
  const { path, exists, adds, problem } = preview
  const text =
    problem === 'location' ? t('projectFolders.problemLocation', { path }) :
    problem === 'name' ? t('projectFolders.problemName') :
    problem === 'unusable' ? t('projectFolders.problemUnusable', { path }) :
    problem === 'used' ? t('projectFolders.problemUsed', { path }) :
    !exists ? t('projectFolders.createsFolder', { path }) :
    adds.length > 0 ? t('projectFolders.completesFolder', { path, parts: adds.join(', ') }) :
    t('projectFolders.usesFolder', { path })
  return <p className={`min-h-10 text-label-sm [overflow-wrap:anywhere] ${problem ? 'text-destructive' : 'text-tertiary'}`}>{text}</p>
}
