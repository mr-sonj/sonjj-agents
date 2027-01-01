/** Put a template, or a list of the notes in a folder, into the note being written. */

import * as React from 'react'
import { LayoutTemplate } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { FileEntry } from '@craft-agent/shared/sonjj/files/types'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { canBeListed } from './list-line'
import { ListOptions } from './ListOptions'
import { localNow } from './local-now'
import type { OpenFile } from './open-file'
import { folderOf, nameOf } from './paths'
import { shownDots } from './shown-dots'
import { type FilesStore, workspaceOf } from './store'
import { errorText } from './use-files'

const ITEM = 'block w-full truncate rounded-md px-2 py-1 text-left text-label text-secondary outline-none hover:bg-fill-hover hover:text-foreground focus-visible:bg-fill-hover'

export function Templates({ file, store, onInsert }: { file: OpenFile; store: FilesStore; onInsert: (text: string) => void }) {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = React.useState(false)
  const [templates, setTemplates] = React.useState<FileEntry[] | null>(null)
  const [folders, setFolders] = React.useState<string[]>([])
  /** The folder to be listed, once it is chosen */
  const [listed, setListed] = React.useState<string | null>(null)
  const inserted = React.useRef(false)

  const open = (isOpen: boolean) => {
    inserted.current = false
    setIsOpen(isOpen)
    if (!isOpen) return
    setTemplates(null)
    setFolders([])
    setListed(null)
    const shown = shownDots(workspaceOf(store))
    store.api('list', { path: folderOf(file.state.path) }).then(entries => {
      // Folders for agents are of use here although the tree hides them
      setFolders(entries.filter(({ name, kind }) => kind === 'folder' && canBeListed(name) && (!name.startsWith('.') || name === '.agents' || shown.has(name))).map(({ name }) => name))
    }, () => {})
    store.api('templates', {}).then(setTemplates, error => {
      setIsOpen(false)
      toast.error(errorText(error))
    })
  }
  const insert = async (path: string) => {
    inserted.current = true
    setIsOpen(false)
    try {
      const title = nameOf(file.state.path).replace(/\.\w+$/, '')
      onInsert((await store.api('template', { path, title, now: localNow() })).text)
    } catch (error) {
      toast.error(errorText(error))
    }
  }

  const insertList = (line: string) => {
    inserted.current = true
    setIsOpen(false)
    onInsert(`\n${line}\n`)
  }

  return (
    <Popover open={isOpen} onOpenChange={open}>
      <PopoverTrigger asChild>
        <HeaderIconButton className="bg-floating shadow-elev-1" icon={<LayoutTemplate className="h-4 w-4" />} aria-label={t('sonjjFiles.insertTemplate')} title={t('sonjjFiles.insertTemplate')} />
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="max-h-96 overflow-y-auto p-1" onCloseAutoFocus={event => { if (inserted.current) event.preventDefault() }}>
        {listed !== null ? <ListOptions folder={listed} base={folderOf(file.state.path)} store={store} onBack={() => setListed(null)} onInsert={insertList} /> : <>
          {templates?.length === 0 && <p className="px-2 py-1 text-label-sm text-tertiary">{t('sonjjFiles.noTemplates')}</p>}
          {templates?.map(({ name, path }) => (
            <button key={path} type="button" title={path} onClick={() => void insert(path)} className={ITEM}>{name}</button>
          ))}
          <p className="mt-1 border-t border-subtle px-2 pb-1 pt-2 text-label-sm text-tertiary">{t('sonjjFiles.listNotes')}</p>
          {['.', ...folders].map(folder => (
            <button key={folder} type="button" onClick={() => setListed(folder)} className={ITEM}>{folder === '.' ? t('sonjjFiles.thisFolder') : folder}</button>
          ))}
        </>}
      </PopoverContent>
    </Popover>
  )
}
