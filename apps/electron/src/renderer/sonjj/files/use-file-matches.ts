import * as React from 'react'
import type { FileMatch } from '@craft-agent/shared/sonjj/files/types'
import type { FilesStore } from './store'
import { errorText } from './use-files'

const DELAY_MS = 150

/** The files with a name like this, and what they were looked for by; null until some are known. */
export function useFileMatches(store: FilesStore, wanted: string) {
  const [found, setFound] = React.useState<{ query: string; files: FileMatch[]; error?: string } | null>(null)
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
  return found
}
