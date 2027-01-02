/** What the Checklist tab shows: everything at once, or one of the folders the user chose, each with a tab. */

import * as React from 'react'
import { useAtom } from 'jotai'
import { atomWithStorage } from 'jotai/utils'
import { useTranslation } from 'react-i18next'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { type Arranged, countToDo, type FolderTasks, type Shown } from './arrange'
import { type Actions, Note, Section, Ticked, type TickedActions } from './TaskList'

/** The folder chosen last in each workspace. Missing: all of them */
const folderAtom = atomWithStorage<Record<string, string>>('sonjj-checklist-folder', {}, undefined, { getOnInit: true })

/** Undefined for all of them, also when the one chosen last is no longer in the settings. */
export function useFolder(workspaceId: string, folders: FolderTasks[]) {
  const [byWorkspace, setByWorkspace] = useAtom(folderAtom)
  const shown = folders.find(({ folder }) => folder === byWorkspace[workspaceId])
  const show = (folder: string | undefined) => setByWorkspace(({ [workspaceId]: _, ...others }) => folder === undefined ? others : { ...others, [workspaceId]: folder })
  return [shown, show] as const
}

/** No folder is called this: they have no `/` in front */
export const ALL = '/'
const tab = 'max-w-full gap-1 px-2 data-[state=active]:bg-fill-hover data-[state=active]:shadow-none'

/** In more than one line when there are many: none is out of sight. */
export function FolderTabs({ folders, shown, onShow }: { folders: FolderTasks[]; shown: FolderTasks | undefined; onShow: (folder: string | undefined) => void }) {
  const { t } = useTranslation()
  const count = (toDo: number) => toDo > 0 && <span className="shrink-0 text-tertiary tabular-nums">{toDo}</span>
  return (
    <Tabs value={shown?.folder ?? ALL} onValueChange={folder => onShow(folder === ALL ? undefined : folder)} className="shrink-0 px-2 pb-2">
      <TabsList aria-label={t('sonjjNoteTasks.folder')} className="flex h-auto flex-wrap justify-start bg-transparent p-0">
        <TabsTrigger value={ALL} className={tab}>{t('sonjjNoteTasks.all')}</TabsTrigger>
        {folders.map(({ folder, name, recent }) => (
          <TabsTrigger key={folder} value={folder} title={folder} className={tab}><span className="truncate">{name}</span>{count(countToDo(recent))}</TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}

interface ListProps {
  today: string
  workspaceId: string
  actions: Actions
  tickedActions: TickedActions
}

/** `folder`: whose these are, for each to be folded by itself */
function useLists({ today, workspaceId, actions, tickedActions }: ListProps, nameOf?: (file: string) => string | undefined) {
  const { t } = useTranslation()
  const notes = (of: Shown['recent'], isHidden = false) => of.map(note => (
    <Note key={note.file} note={note} today={today} folder={nameOf?.(note.file)} isHidden={isHidden} place={workspaceId} actions={actions} />
  ))
  const placeOf = (section: string, folder?: string) => `${workspaceId}:${section}${folder === undefined ? '' : `:${folder}`}`
  const done = (ticked: Shown['ticked'], folder?: string) => (
    <Section title={t('sonjjNoteTasks.ticked')} count={ticked.length} place={placeOf('ticked', folder)}>
      {ticked.map(task => <Ticked key={`${task.box.file}:${task.line}`} task={task} today={today} folder={nameOf?.(task.box.file)} actions={tickedActions} />)}
    </Section>
  )
  const hidden = (of: Shown['hidden'], folder?: string) => (
    <Section title={t('sonjjNoteTasks.hidden')} count={of.reduce((sum, note) => sum + note.tasks.length, 0)} place={placeOf('hidden', folder)}>{notes(of, true)}</Section>
  )
  return { notes, done, hidden }
}

/** All in one list. `nameOf`: of the folder a note is in, when there is more than one */
export function AllLists({ seen, ticked, nameOf, ...props }: ListProps & { seen: Arranged; ticked: Shown['ticked']; nameOf?: (file: string) => string | undefined }) {
  const { t } = useTranslation()
  const { notes, done, hidden } = useLists(props, nameOf)
  const { workspaceId } = props
  return (
    <>
      {notes(seen.recent)}
      {seen.recent.length === 0 && seen.others.length > 0 && <p className="px-2 py-1 text-label text-tertiary">{t('sonjjNoteTasks.chooseHint')}</p>}
      {done(ticked)}
      <Section title={t('sonjjNoteTasks.others')} place={`${workspaceId}:others`}>{notes(seen.others)}</Section>
      <Section title={t('sonjjNoteTasks.older')} count={countToDo(seen.older)} place={`${workspaceId}:older`}>{notes(seen.older)}</Section>
      {hidden(seen.hidden)}
    </>
  )
}

export function FolderList({ shown, ...props }: ListProps & { shown: FolderTasks }) {
  const { t } = useTranslation()
  const { notes, done, hidden } = useLists(props)
  return (
    <>
      {shown.recent.length > 0 ? notes(shown.recent) : <p className="px-2 py-1 text-label text-tertiary">{t('sonjjNoteTasks.nothingHere')}</p>}
      {done(shown.ticked, shown.folder)}
      {hidden(shown.hidden, shown.folder)}
    </>
  )
}
