/** The search box over the tree; the files found take the tree's place. */

import * as React from 'react'
import { Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { FileMatch } from '@craft-agent/shared/sonjj/files/types'
import type { FilesStore } from './store'
import { errorText } from './use-files'

const DELAY_MS = 150

export function FileSearch({ store, query, onQuery, onOpen }: { store: FilesStore; query: string; onQuery: (query: string) => void; onOpen: (path: string) => void }) {
  const { t } = useTranslation()
  const [found, setFound] = React.useState<{ query: string; files: FileMatch[]; error?: string } | null>(null)
  const wanted = query.trim()

  React.useEffect(() => {
    if (!wanted) return setFound(null)
    let stale = false
    const timer = setTimeout(() => {
      store.api('search', { query: wanted }).then(
        files => { if (!stale) setFound({ query: wanted, files }) },
        error => { if (!stale) setFound({ query: wanted, files: [], error: errorText(error) }) },
      )
    }, DELAY_MS)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [store, wanted])

  return (
    <>
      <div className="mx-2 mb-2 flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-fill-hover px-2 text-label">
        <Search className="size-3.5 shrink-0 text-tertiary" />
        <input
          value={query}
          onChange={event => onQuery(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            // Not the files of an earlier query
            if (event.key === 'Enter' && found?.query === wanted && found.files[0]) onOpen(found.files[0].path)
            if (event.key === 'Escape' && query) {
              event.stopPropagation()
              onQuery('')
            }
          }}
          placeholder={t('sonjjFiles.search')}
          aria-label={t('sonjjFiles.search')}
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-tertiary"
        />
        {query && <button type="button" aria-label={t('common.clear')} onClick={() => onQuery('')} className="text-tertiary hover:text-foreground"><X className="size-3.5" /></button>}
      </div>
      {wanted && found && (
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-4">
          {found.files.length === 0 && <p className="px-2 py-1 text-label-sm text-tertiary">{found.error ?? t('sonjjFiles.noMatches')}</p>}
          {found.files.map(file => (
            <button
              key={file.path}
              type="button"
              title={file.path}
              onClick={() => onOpen(file.path)}
              className="flex w-full min-w-0 flex-col rounded-md px-2 py-1 text-left text-label text-secondary outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="w-full truncate">{file.name.replace(/\.md$/i, '')}</span>
              {file.folder && <span className="w-full truncate text-label-sm text-tertiary">{file.folder}</span>}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
