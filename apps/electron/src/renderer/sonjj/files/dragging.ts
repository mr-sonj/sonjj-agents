/** Moving files and folders in the tree by dragging them. */

import * as React from 'react'
import type { FileEntry } from '@craft-agent/shared/sonjj/files/types'
import { folderOf, isIn } from './paths'

/** Of its own, for a file dropped on the chat or in a text to leave nothing there */
const TYPE = 'application/x-sonjj-file'
const EXPAND_MS = 700

/** What is dragged cannot be asked for until it is dropped */
let dragged: FileEntry | null = null

export const canGoInto = (entry: FileEntry, folder: string) => folderOf(entry.path) !== folder && !isIn(folder, entry.path)

export const dragSource = (entry: FileEntry) => ({
  draggable: true,
  onDragStart: (event: React.DragEvent) => {
    dragged = entry
    event.dataTransfer.setData(TYPE, entry.path)
    event.dataTransfer.effectAllowed = 'move'
  },
  onDragEnd: () => { dragged = null },
})

/** A folder to drop on, with all that is shown in it; `folder` is null for a file, whose folder takes the drop. */
export function useDropFolder(folder: string | null, onDrop: (entry: FileEntry, folder: string) => void, expand?: () => void) {
  const [isOver, setIsOver] = React.useState(false)
  const latestExpand = React.useRef(expand)
  latestExpand.current = expand
  const canExpand = !!expand
  React.useEffect(() => {
    if (!isOver || !canExpand) return
    const timer = setTimeout(() => latestExpand.current?.(), EXPAND_MS)
    return () => clearTimeout(timer)
  }, [isOver, canExpand])
  if (folder === null) return { isOver: false, handlers: {} }

  return {
    isOver,
    handlers: {
      onDragOver: (event: React.DragEvent) => {
        if (!dragged) return
        // The innermost folder decides, also when it is the one the file is in
        event.stopPropagation()
        const can = canGoInto(dragged, folder)
        setIsOver(can)
        if (!can) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      },
      onDragLeave: (event: React.DragEvent) => {
        // Into a folder in it, too: that one is the target now
        if (event.target === event.currentTarget || !event.currentTarget.contains(event.relatedTarget as Node | null)) setIsOver(false)
      },
      onDragOverCapture: (event: React.DragEvent) => {
        const inner = (event.target as Element).closest('[data-drop-folder]')
        if (inner !== event.currentTarget) setIsOver(false)
      },
      onDrop: (event: React.DragEvent) => {
        setIsOver(false)
        if (!dragged) return
        event.stopPropagation()
        event.preventDefault()
        const entry = dragged
        dragged = null
        if (canGoInto(entry, folder)) onDrop(entry, folder)
      },
      'data-drop-folder': '',
    },
  }
}
