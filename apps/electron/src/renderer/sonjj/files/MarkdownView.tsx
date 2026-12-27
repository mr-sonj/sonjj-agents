/** A note to read: its properties, then the text as the app shows Markdown everywhere. */

import * as React from 'react'
import { splitNote } from './frontmatter'
import { shownHeading } from './headings'
import { NoteBody, type Notes } from './NoteBody'
import type { OpenFile } from './open-file'
import { PropertiesTable } from './PropertiesTable'
import { readProperties } from './properties'
import type { Pictures } from './use-pictures'
import { useSelected } from './use-files'

export default function MarkdownView({ file, pictures, notes }: { file: OpenFile; pictures: Pictures; notes: Notes }) {
  const text = useSelected(file, state => state.text)
  const path = useSelected(file, state => state.path)
  const goTo = useSelected(file, state => state.goTo)
  const note = React.useMemo(() => splitNote(text), [text])
  const properties = React.useMemo(() => note.properties && readProperties(note.raw), [note])
  const view = React.useRef<HTMLDivElement>(null)

  // Links followed from here on, not the one that opened the file
  const lastGoTo = React.useRef(goTo)
  React.useEffect(() => {
    if (!goTo || goTo === lastGoTo.current || !('heading' in goTo)) return
    lastGoTo.current = goTo
    const headings = Array.from(view.current?.querySelectorAll('h1, h2, h3, h4, h5, h6') ?? [])
    const shown = headings.map(heading => ({ title: heading.textContent ?? '', isOwn: !heading.closest('[data-embedded-note]') }))
    headings[shownHeading(shown, goTo, file.state.text)]?.scrollIntoView({ block: 'start' })
  }, [goTo, file])

  return (
    <div ref={view} className="min-h-0 flex-1 select-text overflow-y-auto px-8 py-6">
      <div className="mx-auto max-w-[760px] text-sm">
        {properties
          ? <PropertiesTable properties={properties} onFollowLink={notes.follow} />
          : note.raw && <pre className="mb-6 whitespace-pre-wrap border-b border-subtle pb-4 font-mono text-mono-ui text-tertiary">{note.raw}</pre>}
        <NoteBody body={note.body} path={path} notes={notes} pictures={pictures} />
      </div>
    </div>
  )
}
