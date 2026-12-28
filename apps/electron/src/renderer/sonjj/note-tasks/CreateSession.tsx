/** Starting a session from a task: what goes into the chat, and where it works. */

import * as React from 'react'
import { useAtomValue } from 'jotai'
import { ChevronDown, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { NoteTask } from '@craft-agent/shared/sonjj/note-tasks/types'
import { projectsAtom } from '@/atoms/projects'
import { ProjectMenuItems } from '@/components/app-shell/ProjectMenuItems'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuTrigger, StyledDropdownMenuContent, StyledDropdownMenuItem, StyledDropdownMenuSeparator } from '@/components/ui/styled-dropdown'
import { Textarea } from '@/components/ui/textarea'
import { useAppShellContext } from '@/context/AppShellContext'
import { useRegisterModal } from '@/context/ModalContext'
import { useNavigation } from '@/contexts/NavigationContext'
import { cn } from '@/lib/utils'
import { filesApi } from '../files/api'
import { errorText } from '../files/use-files'
import { FolderPicker } from '../project-folders/FolderPicker'
import { canChoose, type Chosen, chosenRefs, defaultChoice, fileOf, type Job, messageFor, toggled } from './message'

const field = 'flex h-control min-w-0 flex-1 items-center gap-1 rounded-md px-2 text-left text-label ring-1 ring-inset ring-border hover:bg-fill-hover'

/** Its end tells folders apart; all of it is in the tooltip */
const shortPath = (path: string) => path.split(/[\\/]/).filter(Boolean).slice(-2).join('/')

/** `path`: of the note. `onDone`: the notes have to be read again */
export function CreateSession({ workspaceId, task, path, onDone, onClose }: { workspaceId: string; task: Job; path: string; onDone: () => void; onClose: () => void }) {
  const { t } = useTranslation()
  const { onCreateSession, onDeleteSession, onInputChange } = useAppShellContext()
  const { navigateToSession } = useNavigation()
  const projects = useAtomValue(projectsAtom)
  const [chosen, setChosen] = React.useState<Chosen>(() => defaultChoice(task))
  const [place, setPlace] = React.useState<{ projectId: string | null; folder: string }>({ projectId: null, folder: '' })
  /** Once the user has set one of them, a suggestion has nothing to say, and their folder stays */
  const isSet = React.useRef({ place: false, folder: false })
  const [picksFolder, setPicksFolder] = React.useState(true)
  /** What the user made of the message; from then on it no longer follows the choices */
  const [edited, setEdited] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  useRegisterModal(true, onClose)

  const words = { partOf: t('sonjjNoteTasks.partOf'), done: t('sonjjNoteTasks.done'), from: t('sonjjNoteTasks.from') }
  // A folder picked from the message would be the one of the note
  const isPlaced = !!place.projectId || !!place.folder || !picksFolder
  const message = edited ?? messageFor(task, chosen, words, isPlaced ? path : undefined)
  const firstMessage = React.useRef(messageFor(task, chosen, words))
  React.useEffect(() => {
    let stale = false
    // Without either the task is still good to start
    filesApi(workspaceId)('noteTasksSuggest', { file: fileOf(task), message: firstMessage.current }).then(
      ({ projectId, folder }) => { if (!stale && !isSet.current.place) setPlace({ projectId, folder: folder ?? '' }) },
      () => {},
    )
    window.electronAPI.getWorkspaceSettings(workspaceId).then(
      settings => { if (!stale) setPicksFolder(settings?.autoWorkingDirectory === true) },
      () => {},
    )
    return () => { stale = true }
  }, [workspaceId, task])

  const setProject = (projectId: string | null) => {
    isSet.current.place = true
    const folder = projects.find(({ config }) => config.id === projectId)?.config.workingDirectory ?? ''
    setPlace(known => ({ projectId, folder: isSet.current.folder ? known.folder : folder }))
  }
  const setFolder = (folder: string) => {
    isSet.current = { place: true, folder: folder !== '' }
    setPlace(known => ({ ...known, folder }))
  }

  const create = async (opens: boolean) => {
    setBusy(true)
    try {
      const { projectId, folder } = place
      const session = await onCreateSession(workspaceId, {
        name: task.title, sessionStatus: 'todo', ...(projectId && { projectId }), ...(folder && { workingDirectory: folder }),
      })
      try {
        await filesApi(workspaceId)('noteTasksLink', { sessionId: session.id, boxes })
      } catch (error) {
        // Empty, and made just now: nobody would know what it is for
        await onDeleteSession(session.id, true)
        throw error
      }
      onInputChange(session.id, message)
      if (opens) navigateToSession(session.id)
      else toast.success(t('sonjjNoteTasks.created', { name: task.title }), { action: { label: t('common.open'), onClick: () => navigateToSession(session.id) } })
      onClose()
    } catch (error) {
      toast.error(errorText(error))
      setBusy(false)
    }
    onDone()
  }

  const boxes = chosenRefs(task, chosen)
  const project = projects.find(({ config }) => config.id === place.projectId)?.config
  const options = projects.map(({ config: { id, slug, name } }) => ({ id, slug, name }))
  return (
    <Dialog open onOpenChange={isOpen => !isOpen && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">{task.title}</DialogTitle>
        </DialogHeader>
        <div className="min-w-0 space-y-4">
          {(task.children.length > 0 || task.details) && (
            <div className="max-h-60 overflow-y-auto">
              <p className="mb-1 text-label-sm text-tertiary">{t('sonjjNoteTasks.include')}</p>
              {task.children.map(box => (
                <Choice key={box.line} box={box} boxes={chosen.boxes} onToggle={box => setChosen(known => ({ ...known, boxes: toggled(task, known.boxes, box) }))} />
              ))}
              {task.details && (
                <label className="flex items-start gap-2 py-1 text-label">
                  <input type="checkbox" className="mt-[3px] size-3.5 shrink-0 accent-accent" checked={chosen.details} onChange={() => setChosen(known => ({ ...known, details: !known.details }))} />
                  <span className="min-w-0">
                    {t('sonjjNoteTasks.details')}
                    <span className="line-clamp-3 whitespace-pre-line text-label-sm text-tertiary [overflow-wrap:anywhere]">{task.details}</span>
                  </span>
                </label>
              )}
            </div>
          )}
          <div>
            <div className="mb-1 flex items-center justify-between text-label-sm text-tertiary">
              <label htmlFor="note-task-message">{t('sonjjNoteTasks.message')}</label>
              {edited !== null && <button type="button" className="hover:text-foreground hover:underline" onClick={() => setEdited(null)}>{t('sonjjNoteTasks.rebuild')}</button>}
            </div>
            <Textarea id="note-task-message" rows={6} className="max-h-60 min-h-0 resize-y text-label" value={message} onChange={event => setEdited(event.target.value)} />
          </div>
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-label">
            <span className="text-secondary">{t('sonjjNoteTasks.project')}</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className={field}>
                  <span className={cn('min-w-0 flex-1 truncate', !project && 'text-tertiary')}>{project?.name ?? t('sessionMenu.noProject')}</span>
                  <ChevronDown aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                </button>
              </DropdownMenuTrigger>
              <StyledDropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
                <ProjectMenuItems projects={options} activeProjectId={project?.id ?? null} onSelect={setProject} menu={{ MenuItem: StyledDropdownMenuItem, Separator: StyledDropdownMenuSeparator }} />
              </StyledDropdownMenuContent>
            </DropdownMenu>
            <span className="text-secondary">{t('sonjjNoteTasks.folder')}</span>
            <div className="flex min-w-0 items-center gap-1">
              <FolderPicker initialPath={place.folder} onSelect={setFolder}>
                {pick => (
                  <button type="button" className={field} title={place.folder || undefined} onClick={pick}>
                    <span className={cn('min-w-0 flex-1 truncate', !place.folder && 'text-tertiary')}>
                      {shortPath(place.folder) || t(picksFolder && !project ? 'sonjjNoteTasks.folderAuto' : 'common.default')}
                    </span>
                  </button>
                )}
              </FolderPicker>
              {place.folder && (
                <button type="button" className="shrink-0 rounded-sm p-1 text-tertiary hover:bg-fill-hover" title={t('common.clear')} aria-label={t('common.clear')} onClick={() => setFolder('')}>
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="secondary" disabled={busy || boxes.length === 0} onClick={() => void create(false)}>{t('sonjjNoteTasks.addTodo')}</Button>
          <Button variant="primary" autoFocus disabled={busy || boxes.length === 0} onClick={() => void create(true)}>{t('sonjjNoteTasks.startNow')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** `isTaken`: under a box that belongs to another session */
function Choice({ box, boxes, isTaken = false, onToggle }: { box: NoteTask; boxes: ReadonlySet<NoteTask>; isTaken?: boolean; onToggle: (box: NoteTask) => void }) {
  const canPick = canChoose(box) && !isTaken
  return (
    <div>
      <label className={cn('flex items-start gap-2 py-1 text-label', !canPick && 'text-tertiary', box.done && 'line-through')}>
        <input type="checkbox" className="mt-[3px] size-3.5 shrink-0 accent-accent" disabled={!canPick} checked={box.done || boxes.has(box)} onChange={() => onToggle(box)} />
        <span className="min-w-0 [overflow-wrap:anywhere]">{box.title}</span>
      </label>
      {box.children.length > 0 && (
        <div className="pl-5">
          {box.children.map(child => <Choice key={child.line} box={child} boxes={boxes} isTaken={isTaken || !!box.sessionId} onToggle={onToggle} />)}
        </div>
      )}
    </div>
  )
}
