import * as React from 'react'
import type { FilesApi } from './api'
import type { OpenFile } from './open-file'
import type { FilesStore } from './store'
import { relativeLinkTarget, wikiLinkTarget } from './wiki-links'

export interface Pictures {
  /** The file a link in the note leads to */
  find: (url: string) => Promise<string | null>
  /** Something an <img> can show; null when there is no such picture */
  load: (url: string) => Promise<string | null>
}

/** The pictures in the note at `path`, each looked up once. */
export function picturesIn(path: () => string, api: FilesApi): Pictures {
  const loaded = new Map<string, Promise<string | null>>()
  const find = async (url: string) => {
    const named = wikiLinkTarget(url)
    const target = named ? named.target : relativeLinkTarget(url)
    return target ? api('resolveLink', { from: path(), target, byPath: named === null }).catch(() => null) : null
  }
  const read = async (url: string) => {
    if (/^https?:/i.test(url)) return url
    const path = await find(url)
    return path && window.electronAPI.readFileDataUrl(path).catch(() => null)
  }
  const load = (url: string) => {
    const known = loaded.get(url)
    if (known) return known
    const picture = read(url)
    loaded.set(url, picture)
    // It may be added later
    void picture.then(found => { if (!found) loaded.delete(url) })
    return picture
  }
  return { find, load }
}

export const usePictures = (file: OpenFile, store: FilesStore): Pictures =>
  React.useMemo(() => picturesIn(() => file.state.path, store.api), [file, store])
