/** Pictures pasted or dropped into a note: saved as files, and shown where they were put. */

import type { ChangeDesc } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { isImage } from './wiki-links'

const two = (value: number) => String(value).padStart(2, '0')

/** A screenshot has no name of its own. */
export function pictureName(name: string, now = new Date()): string {
  const unnamed = /^image(\.\w+)$/i.exec(name)
  if (!unnamed) return name
  const date = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`
  return `Pasted image ${date}${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}${unnamed[1]}`
}

/** The pictures to take from what is pasted: none when it is text that brings a picture of itself along, as from a spreadsheet. */
export function pastedPictures<T extends { name: string }>(text: string, files: readonly T[]): T[] {
  // A copied file comes with its name as text
  const names = new Set(files.map(file => file.name))
  if (text.trim() && !text.trim().split(/[\r\n]+/).every(line => names.has(line.split(/[\\/]/).at(-1)!))) return []
  return files.filter(file => isImage(file.name))
}

interface Range { from: number; to: number }

/** Where to put them after other changes: what was selected gives way, but not what was typed there meanwhile. */
export function movedRange({ from, to }: Range, changes: ChangeDesc): Range {
  let isChanged = false
  changes.iterChangedRanges((start, end) => { isChanged ||= start < to && end > from })
  const start = changes.mapPos(isChanged ? to : from, 1)
  return { from: start, to: isChanged ? start : Math.max(start, changes.mapPos(to, -1)) }
}

/** `save` gives back what to write in `[[ ]]`; null when it did not work, and it has said so. */
export function putPictures(save: (file: File, name: string) => Promise<string | null>) {
  const places = new Set<Range>()

  const put = async (view: EditorView, files: File[], range: Range) => {
    // Typing goes on while they are saved
    const place = { ...range }
    places.add(place)
    try {
      const links: string[] = []
      for (const file of files) {
        const link = await save(file, pictureName(file.name))
        if (link !== null) links.push(`![[${link}]]`)
      }
      if (links.length === 0) return
      const insert = view.state.toText(links.join(view.state.lineBreak))
      const { from, to } = place
      const { main } = view.state.selection
      const wasHere = main.from === from && main.to === to
      view.dispatch({ changes: { from, to, insert }, ...(wasHere && { selection: { anchor: from + insert.length } }), userEvent: 'input.paste' })
    } finally {
      places.delete(place)
    }
  }

  return [
    EditorView.updateListener.of(update => {
      if (update.docChanged) for (const place of places) Object.assign(place, movedRange(place, update.changes))
    }),
    EditorView.domEventHandlers({
      paste(event, view) {
        const data = event.clipboardData
        const files = data ? pastedPictures(data.getData('text/plain'), Array.from(data.files)) : []
        if (files.length === 0) return false
        event.preventDefault()
        // In place of what is selected, as any other paste, but only once there is something to put there
        const { from, to } = view.state.selection.main
        void put(view, files, { from, to })
        return true
      },
      drop(event, view) {
        const files = Array.from(event.dataTransfer?.files ?? []).filter(file => isImage(file.name))
        if (files.length === 0) return false
        event.preventDefault()
        event.stopPropagation()
        const at = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head
        void put(view, files, { from: at, to: at })
        return true
      },
    }),
  ]
}
