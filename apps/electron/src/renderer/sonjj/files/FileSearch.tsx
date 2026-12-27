/** The search box over the tree; the files found take the tree's place. */

import * as React from 'react'
import { Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { TextMatch, TextSearchResult } from '@craft-agent/shared/sonjj/files/types'
import type { Place } from './open-file'
import type { FilesStore } from './store'
import { cn } from '@/lib/utils'
import { useFileMatches } from './use-file-matches'

/** Reads every note */
const TEXT_DELAY_MS = 300
const MIN_TEXT = 2

/** The notes with the text looked for in them; null until they are known. One search at a time, for typing not to pile them up. */
function useNotesWith(store: FilesStore, wanted: string): TextSearchResult | null {
  const [found, setFound] = React.useState<{ query: string; result: TextSearchResult } | null>(null)
  const running = React.useRef<Promise<unknown>>(Promise.resolve())
  React.useEffect(() => {
    if (wanted.length < MIN_TEXT) return setFound(null)
    let stale = false
    const timer = setTimeout(async () => {
      await running.current
      if (stale) return
      running.current = store.api('searchText', { query: wanted }).then(
        result => { if (!stale) setFound({ query: wanted, result }) },
        // A server from before this search: names are found all the same
        () => { if (!stale) setFound(null) },
      )
    }, TEXT_DELAY_MS)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [store, wanted])
  return found?.query === wanted ? found.result : null
}

function MatchedLine({ match, onOpen }: { match: TextMatch; onOpen: () => void }) {
  const { text, at, length } = match
  return (
    <button type="button" onClick={onOpen} className={cn(ROW, 'block truncate pl-4 text-label-sm text-tertiary')}>
      {text.slice(0, at).trimStart()}<mark className="rounded-xs bg-info/25 text-foreground">{text.slice(at, at + length)}</mark>{text.slice(at + length)}
    </button>
  )
}

const ROW = 'w-full min-w-0 rounded-md px-2 py-1 text-left outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring'

export function FileSearch({ store, query, onQuery, onOpen }: { store: FilesStore; query: string; onQuery: (query: string) => void; onOpen: (path: string, place?: Place) => void }) {
  const { t } = useTranslation()
  const wanted = query.trim()
  const inNotes = useNotesWith(store, wanted)
  const found = useFileMatches(store, wanted)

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
          {found.files.length === 0 && !inNotes?.notes.length && <p className="px-2 py-1 text-label-sm text-tertiary">{found.error ?? t('sonjjFiles.noMatches')}</p>}
          {found.files.map(file => (
            <button
              key={file.path}
              type="button"
              title={file.path}
              onClick={() => onOpen(file.path)}
              className={cn(ROW, 'flex flex-col text-label text-secondary')}
            >
              <span className="w-full truncate">{file.name.replace(/\.md$/i, '')}</span>
              {file.folder && <span className="w-full truncate text-label-sm text-tertiary">{file.folder}</span>}
            </button>
          ))}
          {inNotes?.partial && <p className="px-2 py-1 text-label-sm text-tertiary">{t('sonjjFiles.partialSearch')}</p>}
          {inNotes && inNotes.notes.length > 0 && (
            <>
              <p className="px-2 pb-1 pt-3 text-label-sm font-medium text-tertiary">{t('sonjjFiles.inNotes')}</p>
              {inNotes.notes.map(note => (
                <div key={note.path} className="pb-1">
                  <button type="button" title={note.path} onClick={() => onOpen(note.path, note.matches[0])} className={cn(ROW, 'block truncate text-label text-secondary')}>
                    {note.name.replace(/\.md$/i, '')}
                    {note.folder && <span className="ml-2 text-label-sm text-tertiary">{note.folder}</span>}
                  </button>
                  {note.matches.map(match => <MatchedLine key={match.line} match={match} onOpen={() => onOpen(note.path, match)} />)}
                </div>
              ))}
              {inNotes.more && <p className="px-2 py-1 text-label-sm text-tertiary">{t('sonjjFiles.moreMatches')}</p>}
            </>
          )}
        </div>
      )}
    </>
  )
}
