/** The notes that link to this one, under its text: a line with their number, which opens the list. */

import * as React from 'react'
import { atom, useAtom } from 'jotai'
import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { folderOf, isIn, nameOf } from './paths'
import type { FilesStore } from './store'

/** The same for every note, until the app is closed */
const openAtom = atom(false)

export function Backlinks({ path, store, isActive, onOpen }: { path: string; store: FilesStore; isActive: boolean; onOpen: (path: string) => void }) {
  const { t } = useTranslation()
  const [isOpen, setOpen] = useAtom(openAtom)
  const [{ notes, root }, setFound] = React.useState<{ notes: string[]; root: string }>({ notes: [], root: '' })

  // Every note is read for this, so only when the tab comes up
  React.useEffect(() => {
    if (!isActive) return
    let stale = false
    Promise.all([store.api('backlinks', { path }), store.api('root', {})]).then(
      ([found, folder]) => { if (!stale) setFound({ notes: found, root: folder?.path ?? '' }) },
      error => {
        if (!stale) setFound({ notes: [], root: '' })
        console.error('[Files] Failed to look for backlinks:', error)
      },
    )
    return () => { stale = true }
  }, [store, path, isActive])

  if (notes.length === 0) return null
  return (
    <div className="flex max-h-[40%] shrink-0 flex-col border-t border-subtle text-label-sm">
      <button type="button" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)} className="flex h-8 shrink-0 items-center gap-1 px-3 text-tertiary hover:text-foreground">
        <ChevronRight className={cn('size-3.5 transition-transform duration-micro', isOpen && 'rotate-90')} />
        {t('sonjjFiles.linkedFrom')}
        <span className="ml-1 tabular-nums">{notes.length}</span>
      </button>
      {isOpen && (
        <div className="min-h-0 overflow-y-auto px-2 pb-2">
          {notes.map(note => {
            const folder = folderOf(note)
            return (
              <button key={note} type="button" title={note} onClick={() => onOpen(note)} className="flex w-full min-w-0 items-baseline gap-2 rounded-md px-2 py-1 text-left hover:bg-fill-hover">
                <span className="max-w-[60%] shrink-0 truncate text-secondary">{nameOf(note).replace(/\.md$/i, '')}</span>
                {/* Many notes have the same name, and the end of the folder tells them apart */}
                <span dir="rtl" className="min-w-0 flex-1 truncate text-left text-tertiary"><bdi>{root && isIn(folder, root) ? folder.slice(root.length + 1) : folder}</bdi></span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
