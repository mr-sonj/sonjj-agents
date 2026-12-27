/** ⌘F in the editor: find, and replace, in the file shown. */

import * as React from 'react'
import { ArrowDown, ArrowUp, CaseSensitive, Replace, ReplaceAll, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import {
  closeSearchPanel, findNext, findPrevious, getSearchQuery, openSearchPanel, replaceAll, replaceNext, search, SearchQuery, setSearchQuery,
} from '@codemirror/search'
import { EditorSelection, type EditorState, type TransactionSpec } from '@codemirror/state'
import { EditorView, keymap, runScopeHandlers, type Panel, type ViewUpdate } from '@codemirror/view'
import { cn } from '@/lib/utils'

/** Counting stops here, for a letter in a large file not to hold up typing */
const MAX_COUNTED = 999

/** Which match is selected, 0 for none, and how many there are. */
export function matchCount(state: EditorState, query: SearchQuery): { at: number; total: number; more: boolean } {
  if (!query.valid) return { at: 0, total: 0, more: false }
  const { from, to } = state.selection.main
  const matches = query.getCursor(state)
  let at = 0
  let total = 0
  for (let next = matches.next(); !next.done; next = matches.next()) {
    if (total === MAX_COUNTED) return { at, total, more: true }
    total++
    if (next.value.from === from && next.value.to === to) at = total
  }
  return { at, total, more: false }
}

/** Take a new query, and go to its first match from the selection on. */
export function queryChange(state: EditorState, query: SearchQuery): TransactionSpec {
  const effects = [setSearchQuery.of(query)]
  if (!query.valid) return { effects }
  const { from } = state.selection.main
  let match = query.getCursor(state, from).next()
  if (match.done) match = query.getCursor(state).next()
  if (match.done) return { effects }
  const selection = EditorSelection.range(match.value.from, match.value.to)
  return { effects: [...effects, EditorView.scrollIntoView(selection, { y: 'center' })], selection, userEvent: 'select.search' }
}

function Field({ label, ...props }: React.ComponentProps<'input'> & { label: string }) {
  return (
    <input
      aria-label={label}
      placeholder={label}
      spellCheck={false}
      className="h-6 min-w-0 flex-1 rounded-md bg-fill-hover px-2 text-label outline-none placeholder:text-tertiary focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
      {...props}
    />
  )
}

function PanelButton({ label, isOn, children, ...props }: React.ComponentProps<'button'> & { label: string; isOn?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={isOn}
      className={cn('grid size-6 shrink-0 place-items-center rounded-md text-secondary hover:bg-fill-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-40', isOn && 'bg-fill-selected text-accent')}
      {...props}
    >
      {children}
    </button>
  )
}

function FindPanel({ view }: { view: EditorView }) {
  const { t } = useTranslation()
  const query = getSearchQuery(view.state)
  const { at, total, more } = matchCount(view.state, query)
  const change = (changed: { search?: string; replace?: string; caseSensitive?: boolean }) => {
    const next = new SearchQuery({ search: query.search, replace: query.replace, caseSensitive: query.caseSensitive, literal: true, ...changed })
    view.dispatch(changed.replace === undefined ? queryChange(view.state, next) : { effects: setSearchQuery.of(next) })
  }
  const onEnter = (run: (event: React.KeyboardEvent) => void) => (event: React.KeyboardEvent) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    event.preventDefault()
    run(event)
  }
  return (
    <div className="flex flex-col gap-1 px-3 py-1.5 font-sans">
      <div className="flex items-center gap-1">
        {/* `main-field`: the editor puts the focus there on ⌘F */}
        <Field
          label={t('sonjjFiles.find')}
          value={query.search}
          onChange={event => change({ search: event.target.value })}
          onKeyDown={onEnter(event => (event.shiftKey ? findPrevious : findNext)(view))}
          {...{ 'main-field': 'true' }}
        />
        <span className="shrink-0 px-1 text-label-sm tabular-nums text-tertiary">
          {query.search && t('sonjjFiles.matchOf', { at, total: more ? `${total}+` : total })}
        </span>
        <PanelButton label={t('sonjjFiles.matchCase')} isOn={query.caseSensitive} onClick={() => change({ caseSensitive: !query.caseSensitive })}><CaseSensitive className="size-4" /></PanelButton>
        <PanelButton label={t('sonjjFiles.previousMatch')} disabled={total === 0} onClick={() => findPrevious(view)}><ArrowUp className="size-3.5" /></PanelButton>
        <PanelButton label={t('sonjjFiles.nextMatch')} disabled={total === 0} onClick={() => findNext(view)}><ArrowDown className="size-3.5" /></PanelButton>
        <PanelButton label={t('common.close')} onClick={() => closeSearchPanel(view)}><X className="size-3.5" /></PanelButton>
      </div>
      <div className="flex items-center gap-1">
        <Field label={t('sonjjFiles.replace')} value={query.replace} onChange={event => change({ replace: event.target.value })} onKeyDown={onEnter(() => replaceNext(view))} />
        <PanelButton label={t('sonjjFiles.replace')} disabled={total === 0} onClick={() => replaceNext(view)}><Replace className="size-3.5" /></PanelButton>
        <PanelButton label={t('sonjjFiles.replaceAll')} disabled={total === 0} onClick={() => replaceAll(view)}><ReplaceAll className="size-3.5" /></PanelButton>
      </div>
    </div>
  )
}

function createPanel(view: EditorView): Panel {
  const dom = document.createElement('div')
  dom.onkeydown = event => { if (runScopeHandlers(view, event, 'search-panel')) event.preventDefault() }
  const root = createRoot(dom)
  // At once: a controlled field drawn later would lose the place of the cursor in it, and ⌘F looks for the field right away
  const draw = () => flushSync(() => root.render(<FindPanel view={view} />))
  draw()
  return {
    dom,
    top: true,
    mount: () => dom.querySelector<HTMLInputElement>('[main-field]')?.select(),
    update: (update: ViewUpdate) => {
      if (update.docChanged || update.selectionSet || update.transactions.some(transaction => transaction.effects.some(effect => effect.is(setSearchQuery)))) draw()
    },
    destroy: () => setTimeout(() => root.unmount()),
  }
}

export const findInFile = [
  search({ createPanel, top: true, literal: true }),
  keymap.of([
    { key: 'Mod-f', run: openSearchPanel, scope: 'editor search-panel' },
    { key: 'Mod-g', run: findNext, shift: findPrevious, scope: 'editor search-panel', preventDefault: true },
    { key: 'Escape', run: closeSearchPanel, scope: 'editor search-panel' },
  ]),
  EditorView.theme({
    '.cm-panels': { backgroundColor: 'var(--surface-paper)', color: 'var(--foreground)' },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid color-mix(in oklab, var(--foreground) 10%, transparent)' },
    '.cm-searchMatch': { backgroundColor: 'color-mix(in oklab, var(--info) 25%, transparent)', borderRadius: '2px' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'color-mix(in oklab, var(--info) 55%, transparent)' },
  }),
]
