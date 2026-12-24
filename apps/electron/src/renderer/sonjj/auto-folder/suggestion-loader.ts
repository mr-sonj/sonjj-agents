/** Asks the server where a new chat would go as its message is written: once typing stops, only for the latest text. */

import type { FolderDraft, FolderSuggestions } from '@craft-agent/shared/protocol'
import { likelyFolders } from './folder-tags'

const TYPING_PAUSE_MS = 500

export interface SuggestionState {
  /** For the latest answered draft; `null` when there are none to show. */
  suggestions: FolderSuggestions | null
  /** The message changed since. */
  pending: boolean
}

export interface SuggestionLoader {
  update(draft: FolderDraft): void
  /** Ask again now: the folder or the settings changed. */
  reload(): void
  dispose(): void
}

export function createSuggestionLoader({ ask, onChange, delayMs = TYPING_PAUSE_MS }: {
  ask: (draft: FolderDraft) => Promise<FolderSuggestions | null>
  onChange: (state: SuggestionState) => void
  delayMs?: number
}): SuggestionLoader {
  const keyOf = (draft: FolderDraft) => JSON.stringify([draft.text.trim(), ...(draft.attachments ?? []).map(attachment => attachment.name)])
  let state: SuggestionState = { suggestions: null, pending: false }
  let draft: FolderDraft | undefined
  let asked: { key: string; answered: boolean } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false

  const set = (next: SuggestionState) => {
    if (next.suggestions === state.suggestions && next.pending === state.pending) return
    state = next
    onChange(state)
  }

  const askNow = () => {
    if (!draft || disposed) return
    clearTimeout(timer)
    const request = { key: keyOf(draft), answered: false }
    asked = request
    ask(draft).catch(() => null).then(answer => {
      if (disposed || asked !== request) return
      request.answered = true
      // The text changed while this was on its way: the next answer counts
      if (keyOf(draft!) !== request.key) return
      const previous = state.suggestions
      // Nothing is asked once the user picked: what was found stays on offer
      const suggestions = answer?.mode === 'picked' && previous ? { ...answer, likely: likelyFolders(previous) } : answer
      set({ suggestions, pending: false })
    })
  }

  return {
    update(next) {
      if (disposed || (draft && keyOf(draft) === keyOf(next))) return
      const isFirst = !draft
      draft = next
      if (isFirst) return askNow()
      // The user's own pick stands whatever they write
      if (state.suggestions?.mode === 'picked') return
      clearTimeout(timer)
      if (asked?.key === keyOf(next) && !asked.answered) return
      set({ ...state, pending: true })
      timer = setTimeout(askNow, delayMs)
    },
    reload: askNow,
    dispose() {
      disposed = true
      clearTimeout(timer)
    },
  }
}
