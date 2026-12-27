/**
 * A note shown as it reads, while it stays plain Markdown: the marks are hidden except on the lines being edited, links
 * can be clicked, boxes ticked, pictures seen. Only what is shown changes, never the text.
 */

import { syntaxTree } from '@codemirror/language'
import { searchPanelOpen } from '@codemirror/search'
import type { EditorState, Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import katex from 'katex'
import { isProse } from './block-places'
import { calloutOf } from './callouts'
import { findMarks } from './note-marks'
import { findTags } from './tags'
import type { Pictures } from './use-pictures'
import { findWikiLinks, isImage, wikiLinkUrl } from './wiki-links'

const hidden = Decoration.replace({})
const link = Decoration.mark({ class: 'cm-live-link' })
/** On the line being edited: coloured, but a click puts the cursor in it */
const linkText = Decoration.mark({ class: 'cm-live-link-text' })
const tagLink = Decoration.mark({ class: 'cm-live-link cm-live-tag' })
const tagText = Decoration.mark({ class: 'cm-live-link-text cm-live-tag' })
const code = Decoration.mark({ class: 'cm-live-code' })
const done = Decoration.mark({ class: 'cm-live-done' })
const quoteLine = Decoration.line({ class: 'cm-live-quote' })
const calloutTitle = Decoration.line({ class: 'cm-live-callout-title' })
const codeLine = Decoration.line({ class: 'cm-live-codeblock' })

class Bullet extends WidgetType {
  override eq() { return true }
  toDOM() {
    const dot = document.createElement('span')
    dot.className = 'cm-live-bullet'
    dot.textContent = '•'
    return dot
  }
  override ignoreEvent() { return false }
}

class Rule extends WidgetType {
  override eq() { return true }
  toDOM() {
    const line = document.createElement('span')
    line.className = 'cm-live-rule'
    return line
  }
  override ignoreEvent() { return false }
}

/** The name of a callout without a title */
class CalloutName extends WidgetType {
  constructor(private readonly name: string) { super() }
  override eq(other: CalloutName) { return other.name === this.name }
  toDOM() {
    const name = document.createElement('span')
    name.textContent = this.name
    return name
  }
  override ignoreEvent() { return false }
}

class Checkbox extends WidgetType {
  constructor(private readonly checked: boolean) { super() }
  override eq(other: Checkbox) { return other.checked === this.checked }
  toDOM(view: EditorView) {
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = this.checked
    box.className = 'cm-live-checkbox'
    // The cursor stays where it is
    box.onmousedown = event => event.preventDefault()
    box.onclick = event => {
      // The text decides what is shown
      event.preventDefault()
      const at = view.posAtDOM(box)
      const mark = view.state.sliceDoc(at, at + 3)
      if (/^\[[ xX]\]$/.test(mark)) view.dispatch({ changes: { from: at + 1, to: at + 2, insert: mark[1] === ' ' ? 'x' : ' ' }, userEvent: 'input' })
    }
    return box
  }
}

class Picture extends WidgetType {
  constructor(private readonly url: string, private readonly label: string, private readonly pictures: Pictures) { super() }
  override eq(other: Picture) { return other.url === this.url && other.label === this.label && other.pictures === this.pictures }
  toDOM(view: EditorView) {
    const frame = document.createElement('span')
    frame.className = 'cm-live-picture'
    void this.pictures.load(this.url).then(source => {
      if (!source) {
        frame.textContent = this.label || this.url
        frame.classList.add('cm-live-missing')
        return
      }
      const image = document.createElement('img')
      image.alt = this.label
      // `![[picture.png|300]]`
      const width = /^(\d+)(x\d+)?$/.exec(this.label)?.[1]
      if (width) image.style.width = `${width}px`
      image.onload = () => view.requestMeasure()
      image.src = source
      frame.replaceChildren(image)
    })
    return frame
  }
  override ignoreEvent() { return false }
}

class Formula extends WidgetType {
  constructor(private readonly formula: string) { super() }
  override eq(other: Formula) { return other.formula === this.formula }
  toDOM() {
    const place = document.createElement('span')
    // What cannot be read is shown in red, as written
    place.innerHTML = katex.renderToString(this.formula, { throwOnError: false })
    return place
  }
  override ignoreEvent() { return false }
}

const highlight = Decoration.mark({ class: 'cm-live-highlight' })
const bullet = Decoration.replace({ widget: new Bullet() })
const rule = Decoration.replace({ widget: new Rule() })

/** `isFocused`: only then are there lines being edited. While finding too, for what is found not to be hidden. */
export function previewDecorations(state: EditorState, visible: readonly { from: number; to: number }[], isFocused: boolean, pictures: Pictures): DecorationSet {
  const { doc, selection } = state
  const found: Range<Decoration>[] = []
  const edited = isFocused ? selection.ranges.map(({ from, to }) => ({ from: doc.lineAt(from).from, to: doc.lineAt(to).to })) : []
  const isEdited = (from: number, to: number) => edited.some(line => from <= line.to && to >= line.from)
  const holdsCursor = (from: number, to: number) => isFocused && selection.ranges.some(range => range.from <= to && range.to >= from)
  const add = (decoration: Decoration, from: number, to: number) => {
    // A plugin may not replace line ends
    if (from < to && (decoration.spec.class || doc.lineAt(from).to >= to)) found.push(decoration.range(from, to))
  }
  const picture = (url: string, label: string, from: number, to: number) => add(Decoration.replace({ widget: new Picture(url, label, pictures) }), from, to)
  const eachLine = (from: number, to: number, decoration: Decoration) => {
    for (let at = from; at <= to;) {
      const line = doc.lineAt(at)
      found.push(decoration.range(line.from))
      at = line.to + 1
    }
  }

  for (const { from, to } of visible) {
    // Parts of the tree that hold more than what is visible are cut to it
    const clip = (node: { from: number; to: number }) => [Math.max(node.from, from), Math.min(node.to, to)] as const

    syntaxTree(state).iterate({
      from, to,
      enter: ref => {
        const { name } = ref
        const parent = () => ref.node.parent?.name ?? ''
        if (name === 'Frontmatter' || name === 'HTMLBlock' || name === 'CommentBlock') return false
        if (name === 'FencedCode') {
          eachLine(...clip(ref), codeLine)
          return false
        }
        if (name === 'Blockquote') {
          if (parent() === 'Blockquote') return
          const first = doc.lineAt(ref.from)
          const callout = calloutOf(first.text)
          if (!callout) {
            eachLine(...clip(ref), quoteLine)
            return
          }
          eachLine(...clip(ref), Decoration.line({ class: 'cm-live-callout', attributes: { style: `--callout: ${callout.color}` } }))
          found.push(calloutTitle.range(first.from))
          if (!isEdited(first.from, first.to)) {
            const titled = first.text.slice(callout.titleFrom).trim() !== ''
            add(titled ? hidden : Decoration.replace({ widget: new CalloutName(callout.title) }), first.from + callout.markFrom, first.from + callout.titleFrom)
          }
          return
        }
        if (name === 'InlineCode') add(code, ref.from, ref.to)
        else if (name === 'ListMark') {
          const line = doc.lineAt(ref.from)
          const after = line.text.slice(ref.to - line.from)
          if (/^\s+\[[ xX]\](\s|$)/.test(after)) {
            if (!holdsCursor(ref.from, ref.to)) add(hidden, ref.from, ref.to + /^\s+/.exec(after)![0].length)
          } else if (/^[-*+]$/.test(state.sliceDoc(ref.from, ref.to)) && /^\s/.test(after) && !holdsCursor(ref.from, ref.to)) add(bullet, ref.from, ref.to)
        } else if (name === 'TaskMarker') {
          const isDone = /x/i.test(state.sliceDoc(ref.from, ref.to))
          if (!holdsCursor(ref.from + 1, ref.to - 1)) add(Decoration.replace({ widget: new Checkbox(isDone) }), ref.from, ref.to)
          if (isDone) add(done, ref.to + 1, ref.node.parent?.to ?? ref.to)
        } else if (name === 'Autolink' || (name === 'URL' && !['Link', 'Image', 'Autolink', 'LinkReference'].includes(parent()))) {
          add(isEdited(ref.from, ref.to) ? linkText : link, ref.from, ref.to)
        } else if (isEdited(ref.from, ref.to)) {
          return
        } else if (name === 'HeaderMark' && parent().startsWith('ATXHeading')) {
          const line = doc.lineAt(ref.from)
          const before = line.text.slice(0, ref.from - line.from)
          // `# Title` or, at the end, `Title #`
          if (!before.trim()) add(hidden, ref.from, ref.to + /^\s*/.exec(line.text.slice(ref.to - line.from))![0].length)
          else add(hidden, ref.from - (before.length - before.trimEnd().length), ref.to)
        } else if (name === 'EmphasisMark' || name === 'StrikethroughMark' || (name === 'CodeMark' && parent() === 'InlineCode')) {
          add(hidden, ref.from, ref.to)
        } else if (name === 'QuoteMark') {
          add(hidden, ref.from, ref.to + (state.sliceDoc(ref.to, ref.to + 1) === ' ' ? 1 : 0))
        } else if (name === 'HorizontalRule') {
          add(rule, ref.from, ref.to)
        } else if (name === 'Link' || name === 'Image') {
          const url = ref.node.getChild('URL')
          const [open, close] = ref.node.getChildren('LinkMark')
          if (!url || !open || !close) return
          const target = state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '')
          if (name === 'Image') {
            picture(target, state.sliceDoc(open.to, close.from), ref.from, ref.to)
            return false
          }
          // With no text there would be nothing left to see
          if (open.to === close.from) return
          add(hidden, ref.from, open.to)
          add(link, open.to, close.from)
          add(hidden, close.from, ref.to)
        }
      },
    })

    for (let at = from; at <= to;) {
      const line = doc.lineAt(at)
      at = line.to + 1
      if (/\$|==/.test(line.text)) {
        for (const mark of findMarks(line.text)) {
          const [start, end] = [line.from + mark.from, line.from + mark.to]
          if (!isProse(state, start)) continue
          const isPlain = isEdited(start, end)
          if (mark.kind === 'math') {
            if (!isPlain) add(Decoration.replace({ widget: new Formula(mark.inner) }), start, end)
            continue
          }
          add(highlight, start, end)
          if (!isPlain) {
            add(hidden, start, start + 2)
            add(hidden, end - 2, end)
          }
        }
      }
      if (line.text.includes('#')) {
        for (const tag of findTags(line.text)) {
          const [start, end] = [line.from + tag.from, line.from + tag.to]
          if (isProse(state, start + 1)) add(isEdited(start, end) ? tagText : tagLink, start, end)
        }
      }
      if (!line.text.includes('[[')) continue
      for (const wiki of findWikiLinks(line.text)) {
        const start = line.from + wiki.from
        const end = line.from + wiki.to
        if (!isProse(state, start + 2)) continue
        if (isEdited(start, end)) {
          add(linkText, start, end)
          continue
        }
        const embeds = doc.sliceString(start, start + 1) === '!'
        if (embeds && isImage(wiki.target)) {
          picture(wikiLinkUrl(wiki), wiki.label === wiki.target ? '' : wiki.label, start, end)
          continue
        }
        const text = doc.sliceString(start, end)
        const opening = embeds ? 3 : 2
        const bar = text.indexOf('|')
        const shownFrom = start + (bar > 0 && text.slice(bar + 1, -2).trim() ? bar + 1 : opening)
        add(hidden, start, shownFrom)
        add(link, shownFrom, end - 2)
        add(hidden, end - 2, end)
      }
    }
  }
  return Decoration.set(found, true)
}

const theme = EditorView.theme({
  '.cm-live-link, .cm-live-link-text': { color: 'var(--accent)' },
  '.cm-live-link': { cursor: 'pointer' },
  '.cm-live-highlight': { backgroundColor: 'color-mix(in oklab, var(--info) 30%, transparent)', borderRadius: '2px' },
  '.cm-live-tag': { backgroundColor: 'color-mix(in oklab, var(--accent) 10%, transparent)', borderRadius: '4px', padding: '0 3px' },
  '.cm-live-link:hover': { textDecoration: 'underline' },
  '.cm-live-code': { backgroundColor: 'color-mix(in oklab, var(--foreground) 7%, transparent)', borderRadius: '4px', padding: '1px 3px' },
  '.cm-live-codeblock': { backgroundColor: 'color-mix(in oklab, var(--foreground) 4%, transparent)', fontFamily: 'var(--font-mono)', fontSize: '0.92em' },
  '.cm-line.cm-live-quote': { borderLeft: '3px solid color-mix(in oklab, var(--foreground) 20%, transparent)', backgroundClip: 'content-box', color: 'var(--text-secondary)', marginLeft: '20px', paddingLeft: '9px' },
  '.cm-line.cm-live-callout': { borderLeft: '3px solid var(--callout)', backgroundColor: 'color-mix(in oklab, var(--callout) 8%, transparent)', margin: '0 20px', padding: '0 12px' },
  '.cm-live-callout-title': { color: 'var(--callout)', fontWeight: '600' },
  '.cm-live-bullet': { color: 'var(--text-tertiary)' },
  '.cm-live-checkbox': { verticalAlign: '-2px', margin: '0 4px 0 0', accentColor: 'var(--accent)', cursor: 'pointer' },
  '.cm-live-done': { color: 'var(--text-tertiary)', textDecoration: 'line-through' },
  '.cm-live-rule': { display: 'inline-block', width: '100%', verticalAlign: 'middle', borderTop: '1px solid color-mix(in oklab, var(--foreground) 20%, transparent)' },
  '.cm-live-picture img': { display: 'inline-block', maxWidth: '100%', maxHeight: '480px', borderRadius: '6px' },
  '.cm-live-missing': { color: 'var(--text-tertiary)', textDecoration: 'underline dotted' },
})

export function livePreview(pictures: Pictures) {
  const plugin = ViewPlugin.fromClass(class {
    decorations: DecorationSet
    constructor(view: EditorView) { this.decorations = previewDecorations(view.state, view.visibleRanges, view.hasFocus || searchPanelOpen(view.state), pictures) }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged || searchPanelOpen(update.startState) !== searchPanelOpen(update.state) || syntaxTree(update.startState) !== syntaxTree(update.state)) {
        this.decorations = previewDecorations(update.state, update.view.visibleRanges, update.view.hasFocus || searchPanelOpen(update.state), pictures)
      }
    }
  }, { decorations: value => value.decorations })
  return [plugin, theme]
}
