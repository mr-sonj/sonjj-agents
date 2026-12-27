/** The text editor. */

import * as React from 'react'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { yamlFrontmatter } from '@codemirror/lang-yaml'
import { HighlightStyle, indentOnInput, LanguageDescription, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { Compartment, EditorState, Text, type Extension } from '@codemirror/state'
import { drawSelection, EditorView, keymap, lineNumbers } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { fromDisk, lineEnd, pastedText, textFromDisk } from './editor-text'
import type { FilesApi } from './api'
import { chatSelection } from './chat-selection'
import { findHeading } from './headings'
import { linkCompletion } from './link-completion'
import { livePreview } from './live-preview'
import type { OpenFile } from './open-file'
import { isMarkdown, nameOf } from './paths'
import { propertiesEnd, propertiesPanel } from './properties-panel'
import { tables } from './tables'
import type { Pictures } from './use-pictures'
import { findWikiLinks, wikiLinkUrl } from './wiki-links'

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--foreground)', backgroundColor: 'transparent', fontSize: '13px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6' },
  '.cm-content': { padding: '16px 0 40vh', caretColor: 'var(--foreground)' },
  '.cm-line': { padding: '0 20px' },
  '.cm-gutters': { backgroundColor: 'var(--surface-paper)', color: 'var(--text-tertiary)', border: 'none' },
  '.cm-cursor': { borderLeftColor: 'var(--foreground)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'color-mix(in oklab, var(--accent) 25%, transparent)',
  },
})
const proseTheme = EditorView.theme({ '.cm-scroller': { fontFamily: 'var(--font-sans)', fontSize: '14px' } })

const colors = HighlightStyle.define([
  { tag: tags.heading1, fontSize: '1.6em', fontWeight: '700' },
  { tag: tags.heading2, fontSize: '1.35em', fontWeight: '700' },
  { tag: tags.heading3, fontSize: '1.15em', fontWeight: '600' },
  { tag: tags.heading, fontWeight: '600' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.monospace, fontFamily: 'var(--font-mono)', fontSize: '0.92em' },
  { tag: [tags.processingInstruction, tags.meta, tags.comment, tags.contentSeparator], color: 'var(--text-tertiary)' },
  { tag: [tags.link, tags.url, tags.keyword, tags.tagName], color: 'var(--accent)' },
  { tag: [tags.string, tags.regexp, tags.inserted], color: 'var(--success)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--info)' },
  { tag: [tags.propertyName, tags.attributeName, tags.definition(tags.variableName)], color: 'var(--text-secondary)' },
  { tag: [tags.invalid, tags.deleted], color: 'var(--destructive)' },
])

/** The link at a place in a line, as `followLink` takes it. */
function linkAt(line: string, column: number): string | null {
  const wiki = findWikiLinks(line).find(link => column >= link.from && column <= link.to)
  if (wiki) return wiki.target || wiki.heading ? wikiLinkUrl(wiki) : null
  for (const match of line.matchAll(/\[[^\]\n]*\]\(<?([^)\s>]+)>?[^)\n]*\)|(https?:\/\/[^\s<>)\]]+)/g)) {
    if (column >= match.index && column <= match.index + match[0].length) return match[1] ?? match[2]!
  }
  return null
}

function followOnClick(follow: () => (url: string) => void) {
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      if (event.button !== 0) return false
      // A link shown as one is clicked as one; while its text is being changed it takes ⌘
      const shownAsLink = !event.shiftKey && !event.altKey && !!(event.target as Element).closest?.('.cm-live-link')
      if (!shownAsLink && !(event.metaKey || event.ctrlKey)) return false
      const place = view.posAtCoords({ x: event.clientX, y: event.clientY })
      if (place === null) return false
      const line = view.state.doc.lineAt(place)
      const url = linkAt(line.text, place - line.from)
      if (!url) return false
      event.preventDefault()
      follow()(url)
      return true
    },
  })
}

/** Put the cursor at the heading a link asked for, and show it. */
function goToHeading(view: EditorView, heading: string) {
  const line = findHeading(view.state.doc.toString(), heading)
  if (line < 0) return
  const { from } = view.state.doc.line(line + 1)
  view.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: 'start', yMargin: 16 }) })
}

export default function CodeEditor({ file, api, pictures, isActive, wrapsLines, focuses, takeFocus, onFollowLink, onAddToChat, addToChatLabel }: { file: OpenFile; api: FilesApi; pictures: Pictures; isActive: boolean; wrapsLines: boolean; focuses: number; takeFocus: () => boolean; onFollowLink: (url: string) => void; onAddToChat: (part: string) => void; addToChatLabel: string }) {
  const host = React.useRef<HTMLDivElement>(null)
  const viewRef = React.useRef<EditorView | null>(null)
  const [wrapping] = React.useState(() => new Compartment())
  const wraps = React.useRef(wrapsLines)
  wraps.current = wrapsLines
  const follow = React.useRef(onFollowLink)
  follow.current = onFollowLink
  const toChat = React.useRef({ onAddToChat, addToChatLabel })
  toChat.current = { onAddToChat, addToChatLabel }

  React.useEffect(() => {
    const { path, text } = file.state
    const separator = new Compartment()
    const language = new Compartment()
    const prose = isMarkdown(path)
    const syntax: Extension = prose
      ? [yamlFrontmatter({ content: markdown({ base: markdownLanguage, codeLanguages: languages }) }), livePreview(pictures), propertiesPanel(url => follow.current(url)), tables(url => follow.current(url)), linkCompletion(api), proseTheme]
      : lineNumbers()

    const doc = Text.of(text.split(lineEnd(text)))
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc,
        // After the properties: in them, they would show as YAML
        selection: { anchor: prose ? propertiesEnd(doc) : 0 },
        extensions: [
          separator.of(EditorState.lineSeparator.of(lineEnd(text))),
          // Else lines pasted into a CRLF file would go in as one
          EditorView.clipboardInputFilter.of(pastedText),
          history(),
          drawSelection(),
          indentOnInput(),
          wrapping.of(wraps.current ? EditorView.lineWrapping : []),
          syntaxHighlighting(colors),
          // Before the theme, for its own to win
          syntax,
          theme,
          language.of([]),
          followOnClick(() => follow.current),
          chatSelection(() => toChat.current.addToChatLabel, part => toChat.current.onAddToChat(part)),
          keymap.of([{ key: 'Mod-s', run: () => { void file.save(); return true } }, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorView.updateListener.of(update => {
            if (update.docChanged && !update.transactions.every(transaction => transaction.annotation(fromDisk))) file.edit(update.state.sliceDoc())
          }),
        ],
      }),
    })
    viewRef.current = view

    let loadsShown = file.state.loads
    let goTo = file.state.goTo
    if (goTo) goToHeading(view, goTo.heading)
    const unsubscribe = file.subscribe(() => {
      if (file.state.goTo && file.state.goTo !== goTo) {
        goTo = file.state.goTo
        goToHeading(view, goTo.heading)
      }
      if (file.state.loads === loadsShown) return
      loadsShown = file.state.loads
      view.dispatch({ effects: separator.reconfigure(EditorState.lineSeparator.of(lineEnd(file.state.text))) })
      view.dispatch(textFromDisk(view.state, file.state.text))
    })
    if (!prose) {
      LanguageDescription.matchFilename(languages, nameOf(path))?.load().then(
        support => { if (viewRef.current === view) view.dispatch({ effects: language.reconfigure(support) }) },
        error => console.error('[Files] Failed to load the language:', error),
      )
    }
    return () => {
      unsubscribe()
      viewRef.current = null
      view.destroy()
    }
  }, [file, api, pictures, wrapping])

  React.useEffect(() => {
    viewRef.current?.dispatch({ effects: wrapping.reconfigure(wrapsLines ? EditorView.lineWrapping : []) })
  }, [wrapsLines, wrapping])

  React.useEffect(() => { if (isActive && takeFocus()) viewRef.current?.focus() }, [isActive, focuses, file, takeFocus])

  return <div ref={host} className="h-full min-h-0 select-text overflow-hidden" />
}
