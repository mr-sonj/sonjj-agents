/** The text of a note as it reads, with the notes it shows in it. Used to read a note, in the editor, and to look ahead at a link. */

import * as React from 'react'
import { FileText, Pencil } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Markdown, NoFileCode, PlatformProvider, type PlatformActions } from '@craft-agent/ui'
import { calloutsToHtml } from './callouts'
import './callouts.css'
import { partOf, partsOf } from './embeds'
import { marksToMarkdown } from './note-marks'
import { nameOf } from './paths'
import type { FilesStore } from './store'
import { tagsToMarkdown } from './tags'
import { useSelected } from './use-files'
import { picturesIn, type Pictures } from './use-pictures'
import { pictureLines, wikiLinksToMarkdown, wikiLinkUrl, type WikiLink } from './wiki-links'

/** `from`: the note the link is in, when that is another one than the note of the tab */
export type Follow = (url: string, from?: string) => void

/** What drawing other notes takes. */
export interface Notes { store: FilesStore; follow: Follow; platform: () => PlatformActions }

/** Around what the editor draws: outside the app's own tree, pictures and diagrams would not know how to read or open a file. */
export const InEditor = ({ notes, children }: { notes: Notes; children: React.ReactNode }) =>
  <PlatformProvider actions={notes.platform()}>{children}</PlatformProvider>

/** The note with the pictures in it as the app's own picture blocks, once they are found. */
function useWithPictures(body: string, pictures: Pictures): string {
  const [shown, setShown] = React.useState({ body: '', text: '' })
  React.useEffect(() => {
    const places = [...pictureLines(body)]
    if (places.length === 0) return
    let stale = false
    void Promise.all(places.map(async ([line, url]) => [line, await pictures.find(url)] as const)).then(found => {
      if (stale) return
      const lines = body.split('\n')
      for (const [line, src] of found) if (src) lines[line] = `\n\`\`\`image-preview\n${JSON.stringify({ src })}\n\`\`\`\n`
      setShown({ body, text: lines.join('\n') })
    })
    return () => { stale = true }
  }, [body, pictures])
  return shown.body === body && shown.text ? shown.text : body
}

/** What a note may say and the app's Markdown does not know, in its words. */
export const asMarkdown = (text: string) => wikiLinksToMarkdown(tagsToMarkdown(marksToMarkdown(text)))

export function NoteText({ text, pictures, onFollowLink }: { text: string; pictures: Pictures; onFollowLink: (url: string) => void }) {
  // First, for what is in a callout to be as any other text
  const unboxed = React.useMemo(() => calloutsToHtml(text), [text])
  const withPictures = useWithPictures(unboxed, pictures)
  const body = React.useMemo(() => asMarkdown(withPictures), [withPictures])
  // Without the click that comes along for a file
  const follow = React.useCallback((url: string) => onFollowLink(url), [onFollowLink])
  return <NoFileCode><Markdown mode="minimal" onUrlClick={follow} onFileClick={follow} hideFirstMermaidExpand={false}>{body}</Markdown></NoFileCode>
}

/** A whole note, and the notes it shows. */
export function NoteBody({ body, path, notes, pictures }: { body: string; path: string; notes: Notes; pictures: Pictures }) {
  const parts = React.useMemo(() => partsOf(body), [body])
  return parts.map((part, i) => 'embed' in part
    ? <EmbeddedNote key={i} link={part.embed} from={path} notes={notes} />
    : <NoteText key={i} text={part.text} pictures={pictures} onFollowLink={notes.follow} />)
}

type Found = { path: string; text: string } | 'missing' | null

/** The part of a note that a link means. Read again whenever files may have changed. */
export function useLinkedNote({ target, heading }: Pick<WikiLink, 'target' | 'heading'>, from: string, store: FilesStore, byPath = false): Found {
  const refreshes = useSelected(store, state => state.refreshes)
  const saves = useSelected(store, state => state.saves)
  const [found, setFound] = React.useState<Found>(null)
  React.useEffect(() => {
    let stale = false
    const look = async (): Promise<Found> => {
      const path = target ? await store.api('resolveLink', { from, target, byPath }) : from
      const content = path && await store.api('read', { path })
      const text = content && 'text' in content ? partOf(content.text, heading) : null
      return path && text !== null ? { path, text } : 'missing'
    }
    look().catch((): Found => 'missing').then(note => {
      if (stale) return
      // The same text is not drawn again
      setFound(known => known && note && typeof known === 'object' && typeof note === 'object' && known.path === note.path && known.text === note.text ? known : note)
    })
    return () => { stale = true }
  }, [target, heading, from, byPath, store, refreshes, saves])
  return found
}

/** A note shown in another one. The notes it shows itself are links, so that none can go round in circles. */
export function LinkedNote({ found, name, notes }: { found: Found; name: string; notes: Notes }) {
  const { t } = useTranslation()
  const path = typeof found === 'object' ? found?.path ?? '' : ''
  const { store, follow } = notes
  const pictures = React.useMemo(() => picturesIn(() => path, store.api), [path, store])
  const followFrom = React.useCallback((url: string) => follow(url, path), [follow, path])
  if (found === 'missing') return <p className="text-label-sm text-tertiary">{t('sonjjFiles.linkNotFound', { name })}</p>
  if (!found) return null
  return <NoteText text={found.text} pictures={pictures} onFollowLink={followFrom} />
}

export function EmbeddedNote({ link, from, notes, onEdit }: { link: WikiLink; from: string; notes: Notes; onEdit?: () => void }) {
  const { t } = useTranslation()
  const found = useLinkedNote(link, from, notes.store)
  const isFound = typeof found === 'object' && found !== null
  const title = [isFound ? nameOf(found.path).replace(/\.md$/i, '') : link.target, link.heading].filter(Boolean).join(' › ')
  return (
    <div data-embedded-note className="my-2 rounded-lg border-l-2 border-accent/50 bg-fill-hover/50 px-3 py-2 text-sm">
      <div className="mb-1 flex items-center gap-1.5 text-label-sm text-tertiary">
        <FileText className="size-3.5 shrink-0" />
        <button type="button" disabled={!isFound} onClick={() => { if (isFound) notes.follow(wikiLinkUrl(link), from) }} className="min-w-0 truncate enabled:hover:text-foreground enabled:hover:underline">{title}</button>
        {onEdit && <button type="button" aria-label={t('sonjjFiles.edit')} title={t('sonjjFiles.edit')} onClick={onEdit} className="ml-auto shrink-0 hover:text-foreground"><Pencil className="size-3" /></button>}
      </div>
      <div className="max-h-[480px] overflow-y-auto"><LinkedNote found={found} name={link.target || link.heading} notes={notes} /></div>
    </div>
  )
}
