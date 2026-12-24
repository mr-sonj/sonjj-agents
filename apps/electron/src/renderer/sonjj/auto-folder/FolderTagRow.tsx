import { createContext, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Clock, Home, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { folderTags, type FolderTag } from './folder-tags'
import type { SuggestionState } from './suggestion-loader'

const KIND = {
  likely: { Icon: Sparkles, title: 'chat.folderTagLikely' },
  recent: { Icon: Clock, title: 'chat.folderTagRecent' },
  root: { Icon: Home, title: 'chat.folderTagRoot' },
} as const satisfies Record<FolderTag['kind'], unknown>

const SlotContext = createContext<HTMLElement | null>(null)

/** Room for the folder tags above the chat box: the message lives inside the box, the tags outside it. */
export function FolderTagZone({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <SlotContext.Provider value={slot}>
      <div ref={setSlot} />
      {children}
    </SlotContext.Provider>
  )
}

/** Folders a new chat may work in, one click each. `onPick('')` hands the choice back to Auto. */
export function FolderTagRow({ state, workingDirectory, onPick }: {
  state: SuggestionState
  workingDirectory?: string
  onPick: (path: string) => void
}) {
  const { t } = useTranslation()
  const slot = useContext(SlotContext)
  const { suggestions, pending } = state
  const tags = suggestions ? folderTags(suggestions, workingDirectory) : []
  if (!suggestions || tags.length === 0) return null

  const row = (
    <div className={cn('flex gap-1.5 overflow-x-auto px-1 pb-1.5 scrollbar-hide transition-opacity', pending && 'opacity-60')}>
      {tags.map(({ path, kind, label, selected }) => {
        const { Icon, title } = KIND[kind]
        const isPicked = selected && suggestions.mode === 'picked'
        return (
          <button
            key={path}
            type="button"
            aria-pressed={selected}
            title={`${path}\n${t(isPicked ? 'chat.folderTagUnpick' : title)}`}
            // Keeps the caret in the message
            onMouseDown={event => event.preventDefault()}
            onClick={() => onPick(isPicked ? '' : path)}
            className={cn(
              'motion-press inline-flex h-control-sm shrink-0 items-center gap-1.5 rounded-full px-2.5 text-label-sm font-medium ring-1 ring-inset ring-border select-none',
              selected ? 'bg-accent-tint text-accent' : 'bg-raised text-secondary hover:bg-fill-hover hover:text-foreground',
            )}
          >
            <Icon aria-hidden className="size-3.5 shrink-0" />
            <span className="max-w-[200px] truncate">{label}</span>
          </button>
        )
      })}
    </div>
  )
  return slot ? createPortal(row, slot) : row
}
