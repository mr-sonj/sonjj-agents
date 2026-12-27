/** Put a template into the note being written. */

import * as React from 'react'
import { LayoutTemplate } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { FileEntry } from '@craft-agent/shared/sonjj/files/types'
import { HeaderIconButton } from '@/components/ui/HeaderIconButton'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { localNow } from './local-now'
import type { OpenFile } from './open-file'
import { nameOf } from './paths'
import type { FilesStore } from './store'
import { errorText } from './use-files'

export function Templates({ file, store, onInsert }: { file: OpenFile; store: FilesStore; onInsert: (text: string) => void }) {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = React.useState(false)
  const [templates, setTemplates] = React.useState<FileEntry[] | null>(null)
  const inserted = React.useRef(false)

  const open = (isOpen: boolean) => {
    inserted.current = false
    setIsOpen(isOpen)
    if (!isOpen) return
    setTemplates(null)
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

  return (
    <Popover open={isOpen} onOpenChange={open}>
      <PopoverTrigger asChild>
        <HeaderIconButton className="bg-floating shadow-elev-1" icon={<LayoutTemplate className="h-4 w-4" />} aria-label={t('sonjjFiles.insertTemplate')} title={t('sonjjFiles.insertTemplate')} />
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="max-h-96 overflow-y-auto p-1" onCloseAutoFocus={event => { if (inserted.current) event.preventDefault() }}>
        {templates?.length === 0 && <p className="px-2 py-1 text-label-sm text-tertiary">{t('sonjjFiles.noTemplates')}</p>}
        {templates?.map(({ name, path }) => (
          <button key={path} type="button" title={path} onClick={() => void insert(path)} className="block w-full truncate rounded-md px-2 py-1 text-left text-label text-secondary outline-none hover:bg-fill-hover hover:text-foreground focus-visible:bg-fill-hover">{name}</button>
        ))}
      </PopoverContent>
    </Popover>
  )
}
