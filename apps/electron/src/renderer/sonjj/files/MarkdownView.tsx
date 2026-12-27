/** A note to read: its properties, then the text as the app shows Markdown everywhere. */

import * as React from 'react'
import { Markdown } from '@craft-agent/ui'
import { calloutsToHtml } from './callouts'
import './callouts.css'
import { splitNote } from './frontmatter'
import { headingKey } from './headings'
import type { OpenFile } from './open-file'
import { PropertiesTable } from './PropertiesTable'
import { readProperties } from './properties'
import type { Pictures } from './use-pictures'
import { useSelected } from './use-files'
import { pictureLines, wikiLinksToMarkdown } from './wiki-links'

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

export default function MarkdownView({ file, pictures, onFollowLink }: { file: OpenFile; pictures: Pictures; onFollowLink: (url: string) => void }) {
  const text = useSelected(file, state => state.text)
  const goTo = useSelected(file, state => state.goTo)
  const note = React.useMemo(() => splitNote(text), [text])
  const properties = React.useMemo(() => note.properties && readProperties(note.raw), [note])
  // First, for what is in a callout to be as any other text
  const unboxed = React.useMemo(() => calloutsToHtml(note.body), [note])
  const withPictures = useWithPictures(unboxed, pictures)
  const body = React.useMemo(() => wikiLinksToMarkdown(withPictures), [withPictures])
  const view = React.useRef<HTMLDivElement>(null)

  // Links followed from here on, not the one that opened the file
  const lastGoTo = React.useRef(goTo)
  React.useEffect(() => {
    if (!goTo || goTo === lastGoTo.current) return
    lastGoTo.current = goTo
    const headings = Array.from(view.current?.querySelectorAll('h1, h2, h3, h4, h5, h6') ?? [])
    headings.find(heading => headingKey(heading.textContent ?? '') === headingKey(goTo.heading))?.scrollIntoView({ block: 'start' })
  }, [goTo])

  return (
    <div ref={view} className="min-h-0 flex-1 select-text overflow-y-auto px-8 py-6">
      <div className="mx-auto max-w-[760px] text-sm">
        {properties
          ? <PropertiesTable properties={properties} onFollowLink={onFollowLink} />
          : note.raw && <pre className="mb-6 whitespace-pre-wrap border-b border-subtle pb-4 font-mono text-mono-ui text-tertiary">{note.raw}</pre>}
        <Markdown mode="minimal" onUrlClick={onFollowLink} onFileClick={onFollowLink} hideFirstMermaidExpand={false}>{body}</Markdown>
      </div>
    </div>
  )
}
